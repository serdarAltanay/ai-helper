// Oturum olaylarını (sıralı, kalıcı) ekranda gösterilecek öğelere dönüştürür. Saf fonksiyon: aynı olaylar → aynı görünüm.
import type {
  AgentEffort,
  AgentEk,
  AgentEnvelope,
  AgentMode,
  PermissionDecision,
  PermissionRequest,
  TodoItem,
  ToolDisplay,
  TurnSummary,
} from '@yonga/protocol';

export type ToolStatus = 'bekliyor' | 'calisiyor' | 'tamam' | 'hata' | 'reddedildi';

export interface ToolView {
  id: string;
  name: string;
  title: string;
  status: ToolStatus;
  output?: string;
  display?: ToolDisplay;
  permission?: { req: PermissionRequest; decision?: PermissionDecision; note?: string };
}

export type Item =
  | { k: 'user'; key: string; turn: number; text: string; ekler: AgentEk[] }
  | { k: 'assistant'; key: string; head: boolean; content: string; reasoning: string; backend: string | null; tools: ToolView[] }
  | { k: 'summary'; key: string; summary: TurnSummary; undone: boolean }
  | { k: 'undo'; key: string; turn: number; restored: string[]; conflicts: string[] }
  | { k: 'compact'; key: string; upToTurn: number; tokensBefore: number }
  | { k: 'mode'; key: string; mode: AgentMode }
  | { k: 'effort'; key: string; effort: AgentEffort }
  | { k: 'retry'; key: string; attempt: number; reason: string; waitMs: number; discarded: boolean }
  | { k: 'notice'; key: string; text: string }
  | { k: 'error'; key: string; text: string };

export interface View {
  items: Item[];
  todos: TodoItem[];
  mode: AgentMode;
  /** Son kullanıcı mesajından sonra tur sonu gelmedi. */
  running: boolean;
  context: { used: number; limit: number } | null;
  /** Yanıt bekleyen izin isteği var mı. */
  waiting: boolean;
}

export function buildView(envs: AgentEnvelope[], initialMode: AgentMode): View {
  const items: Item[] = [];
  const tools = new Map<string, ToolView>();
  const byReq = new Map<string, ToolView>();
  let todos: TodoItem[] = [];
  let mode = initialMode;
  let running = false;
  let context: View['context'] = null;
  // Model adı turun ilk yanıtında bir kez gösterilir.
  let firstInTurn = false;

  for (const { seq, ev } of envs) {
    const key = `e${seq}`;
    switch (ev.t) {
      case 'session':
        mode = ev.mode;
        break;
      case 'user':
        items.push({ k: 'user', key, turn: ev.turn, text: ev.text, ekler: ev.ekler ?? [] });
        firstInTurn = true;
        running = true;
        break;
      case 'assistant': {
        const tv = ev.toolCalls.map((c) => {
          const t: ToolView = { id: c.id, name: c.name, title: c.name, status: 'bekliyor' };
          tools.set(c.id, t);
          return t;
        });
        items.push({ k: 'assistant', key, head: firstInTurn, content: ev.content, reasoning: ev.reasoning, backend: ev.backend, tools: tv });
        firstInTurn = false;
        break;
      }
      case 'tool_start': {
        const t = tools.get(ev.id);
        if (t) {
          t.title = ev.title;
          t.status = 'calisiyor';
        }
        break;
      }
      case 'permission': {
        const t = tools.get(ev.req.toolId);
        if (t) {
          t.permission = { req: ev.req };
          byReq.set(ev.req.reqId, t);
        }
        break;
      }
      case 'permission_result': {
        const t = byReq.get(ev.reqId);
        if (t?.permission) {
          t.permission.decision = ev.decision;
          t.permission.note = ev.note;
        }
        break;
      }
      case 'tool_result': {
        const t = tools.get(ev.id);
        if (t) {
          t.title = ev.title;
          t.status = ev.denied ? 'reddedildi' : ev.ok ? 'tamam' : 'hata';
          t.output = ev.output;
          t.display = ev.display;
        }
        break;
      }
      case 'todo':
        todos = ev.items;
        break;
      case 'mode':
        mode = ev.mode;
        items.push({ k: 'mode', key, mode: ev.mode });
        break;
      case 'compact':
        items.push({ k: 'compact', key, upToTurn: ev.upToTurn, tokensBefore: ev.tokensBefore });
        break;
      case 'effort':
        items.push({ k: 'effort', key, effort: ev.effort });
        break;
      case 'model_retry':
        items.push({ k: 'retry', key, attempt: ev.attempt, reason: ev.reason, waitMs: ev.waitMs, discarded: ev.discarded });
        break;
      case 'turn_end': {
        // Turu bitiren hata özette de var; aynı metin iki kez gösterilmez.
        const son = items.at(-1);
        if (son?.k === 'error' && son.text === ev.summary.error) items.pop();
        items.push({ k: 'summary', key, summary: ev.summary, undone: false });
        running = false;
        if (ev.summary.context) context = ev.summary.context;
        break;
      }
      case 'undo':
        // Çakışan (elle değiştirilmiş) dosya kaldıysa tur hâlâ zorla geri alınabilir: özet açık kalır.
        if (!ev.conflicts.length) for (const it of items) if (it.k === 'summary' && it.summary.turn >= ev.turn) it.undone = true;
        items.push({ k: 'undo', key, turn: ev.turn, restored: ev.restored, conflicts: ev.conflicts });
        break;
      case 'notice':
        items.push({ k: 'notice', key, text: ev.text });
        break;
      case 'error':
        items.push({ k: 'error', key, text: ev.message });
        break;
      default:
        break;
    }
  }
  let waiting = false;
  if (running) for (const t of tools.values()) if (t.permission && !t.permission.decision) waiting = true;
  return { items, todos, mode, running, context, waiting };
}
