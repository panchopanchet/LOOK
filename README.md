# LOOK · juego + servidor online

Esta carpeta tiene todo lo necesario para jugar con tu amigo:

- `server.js` → el servidor (sin librerías, solo necesita **Node 18 o superior**).
- `public/` → el juego (`index.html`), los iconos y lo necesario para instalarlo como app.

## 1. Probarlo en tu ordenador

```
node server.js
```

Abre `http://localhost:3000` en **dos pestañas** (o una normal y otra de incógnito).
En una pulsa *Jugar → Multijugador → Crear sala con amigo*; en la otra escribe el código de 5 letras.
Arriba del todo debe salir "🟢 Online listo".

## 2. Jugar con tu amigo por internet

Necesitas que el servidor esté en internet con **HTTPS**. Lo más fácil es un servicio de alojamiento
para Node (Render, Railway, Fly.io…). Sus planes gratuitos o de prueba cambian con el tiempo, así que mira
qué ofrecen ahora. Ejemplo con Render:

1. Sube esta carpeta a un repositorio de GitHub.
2. En Render: *New → Web Service* y elige el repositorio.
3. Runtime: **Node**. Build command: `npm install`. Start command: `npm start`.
4. En *Environment* añade `TRUST_PROXY` con valor `1`.
5. Cuando termine, te da una dirección `https://algo.onrender.com`. Ábrela: es tu juego, y el multijugador ya funciona.

Pasa esa dirección a tu amigo. Los dos abrís la misma, uno crea sala y el otro mete el código.

## 3. Instalarlo como app

Abre la dirección de internet (con HTTPS) en el móvil:

- **Android (Chrome):** menú ⋮ → *Instalar aplicación*.
- **iPhone (Safari):** botón Compartir → *Añadir a pantalla de inicio*.

## Cosas que conviene saber

- Las salas viven en la memoria del servidor: si el servidor se reinicia, se borran las salas abiertas
  (el progreso de cada jugador **no** se pierde, está en su móvil).
- En los planes gratuitos el servidor puede "dormirse" si nadie lo usa; la primera conexión tarda un poco.
- El progreso se guarda en cada dispositivo. Usa *Ajustes → Copia de seguridad* para pasarlo de un móvil a otro.
- Cada sala se borra sola tras 6 horas sin actividad. El servidor limita el tamaño de los mensajes y las peticiones
  por IP, y solo deja al invitado escribir sus propias respuestas.
- Si cambias el juego, sustituye `public/index.html`. Si cambias el nombre del archivo del juego, mantén `index.html`.
