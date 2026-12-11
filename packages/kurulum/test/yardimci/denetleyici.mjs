// Testlerde denetleyiciyi ayrı süreçte çalıştırır:  node denetleyici.mjs <kurulum kökü>
const { runSupervisor } = await import('../../src/sunucu.ts');
const { Install } = await import('../../src/layout.ts');
await runSupervisor(new Install(process.argv[2]), { task: true });
