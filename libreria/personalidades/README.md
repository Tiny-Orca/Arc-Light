# Personalidades de Arc-Light

En un grupo, un administrador o dueño del bot puede usar `.adapter lista`, `.adapter marin` y `.adapter default`. El comando acepta cualquiera de los prefijos configurados. Cada grupo guarda su elección en SQLite y el siguiente comando toma la personalidad vigente.

Edita el catálogo en `libreria/personalidades.js` para añadir o modificar una personalidad:

- `name` es el nombre público que reciben los comandos.
- `menu` contiene el título, la frase, las etiquetas y la imagen. `image` acepta una URL HTTPS o un archivo local mediante `new URL(ruta, import.meta.url)`.
- `emojis` define sustituciones para la personalidad completa. `commands.<nombre>.emojis` tiene prioridad para ese comando. Usa el nombre principal del comando, por ejemplo `s` para `sticker`.
- Los comandos reciben `personality` en su contexto. `personality.emoji(original)` aplica el estilo a los textos y `m.react(original)` aplica automáticamente el estilo a las reacciones. `personality.settings` expone los ajustes propios del comando.

Reinicia el proceso después de editar el catálogo. Cambiar la personalidad de un grupo con `adapter` se aplica durante la ejecución del bot.

El menú muestra la versión de `package.json` y la cantidad de participantes informada por WhatsApp. El aviso de reportes aparece cuando hay un comando `report` o `reporte` registrado.
