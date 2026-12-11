// Testlerde Gateway yerine: denetleyiciye IPC ile "hazır" bildirir, "kapat" komutunda ya da bağlantı kopunca çıkar.
process.send?.({ olay: 'hazir', surum: 'sahte', port: 0 });
process.on('message', (m) => {
  if (m?.komut === 'kapat') process.exit(0);
});
process.on('disconnect', () => process.exit(0));
setInterval(() => {}, 60_000);
