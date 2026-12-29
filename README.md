# Spotify Manager v2.4.0

Edición en bloque de nombres, descripciones y visibilidad de tus playlists. Web estática, sin servidor (OAuth con PKCE).

## Configuración
1. En https://developer.spotify.com/dashboard, en tu app, añade la Redirect URI exacta: `https://suku60.github.io/spotify-manager/` (con la barra final) y marca **Web API**.
2. El Client ID está en `config.js`. El Client Secret no se usa: no lo subas.
3. En GitHub: **Settings → Pages → Deploy from a branch → main / (root)**.

## Dar acceso a otra persona
Panel de Spotify → tu app → **User Management** → nombre y correo de su cuenta. Máximo 5 usuarios. Cada uno solo edita sus propias playlists.

## Probar en local
`python3 -m http.server 8000` y añade `http://127.0.0.1:8000/` como Redirect URI (`localhost` no vale).

## Notas
- Nada se modifica en Spotify hasta pulsar **Aplicar**.
- "Deshacer" recupera la última aplicación en ese navegador. Spotify puede ignorar una descripción vacía, así que borrar una recién añadida quizá haya que hacerlo a mano.
- La API no gestiona carpetas ni el orden de tu biblioteca.

## Diseño
Contrato, tokens y auditoría en `docs/design/`. Tipografías Big Shoulders Display y Barlow Semi Condensed (OFL, en `fonts/`).
