// Mostra os alertas de preço enviados por notificação do navegador.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'PokeDecks', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'PokeDecks', { body: d.body || '', icon: '/icon.svg' }));
});
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.openWindow('/desejos')); });
