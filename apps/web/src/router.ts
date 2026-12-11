import { useEffect, useState } from 'react';

// Hash tabanlı yönlendirme: sunucu tarafında ek yapılandırma gerektirmez, bağımlılık yok.
//   #/                 yeni sohbet
//   #/c/<id>           sohbet
//   #/ajan             ajan: klasör seç ve başlat
//   #/ajan/<id>        ajan oturumu
//   #/yonetim/<sekme>  yönetim paneli

export type AdminTab = 'erisim' | 'modeller' | 'sunucu' | 'dokumanlar' | 'denetim' | 'sistem';

export type Route =
  | { name: 'new' }
  | { name: 'chat'; id: string }
  | { name: 'agent' }
  | { name: 'agentSession'; id: string }
  | { name: 'admin'; tab: AdminTab };

const ADMIN_TABS: AdminTab[] = ['erisim', 'modeller', 'sunucu', 'dokumanlar', 'denetim', 'sistem'];

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'c' && parts[1]) return { name: 'chat', id: parts[1] };
  if (parts[0] === 'ajan') return parts[1] ? { name: 'agentSession', id: parts[1] } : { name: 'agent' };
  if (parts[0] === 'yonetim') {
    const tab = (parts[1] ?? 'erisim') as AdminTab;
    return { name: 'admin', tab: ADMIN_TABS.includes(tab) ? tab : 'erisim' };
  }
  return { name: 'new' };
}

export function hrefFor(route: Route): string {
  switch (route.name) {
    case 'new':
      return '#/';
    case 'chat':
      return `#/c/${route.id}`;
    case 'agent':
      return '#/ajan';
    case 'agentSession':
      return `#/ajan/${route.id}`;
    case 'admin':
      return `#/yonetim/${route.tab}`;
  }
}

export const isAgentRoute = (r: Route) => r.name === 'agent' || r.name === 'agentSession';

export function navigate(route: Route, replace = false): void {
  const href = hrefFor(route);
  if (replace) history.replaceState(null, '', href);
  else history.pushState(null, '', href);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    window.addEventListener('hashchange', on);
    window.addEventListener('popstate', on);
    return () => {
      window.removeEventListener('hashchange', on);
      window.removeEventListener('popstate', on);
    };
  }, []);
  return route;
}
