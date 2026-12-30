self.addEventListener('push', (event) =>
  event.waitUntil(
    self.registration.showNotification('InstaConnect', {
      body: 'New activity on your account',
      icon: '/icon.svg',
      data: event.data?.json(),
    }),
  ),
)
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.link || '/notifications', self.location.origin)
  if (url.origin === self.location.origin) event.waitUntil(clients.openWindow(url.href))
})
