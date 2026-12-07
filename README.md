# Control de stock por código de barras

App web para celular que escanea el código de barras de un producto, muestra cuánto hay en bodega y permite registrar entradas y salidas. Los datos viven en una hoja de Google.

Autor: Milovan Aros ([@Miloski23](https://github.com/Miloski23))

## Cómo funciona

```
Celular (esta app)  →  Apps Script (la API)  →  Hoja de Google (los datos)
```

- **Esta app** es un solo archivo HTML. Se abre con un link y se instala como ícono en el celular.
- **El Apps Script** vive pegado a la hoja y expone cuatro operaciones: `ping`, `buscar`, `listar`, `movimiento` y `alta`.
- **La hoja** tiene tres pestañas: `Productos`, `Movimientos` y `Config`.

## Lectura de códigos

Usa la API `BarcodeDetector` del navegador cuando está disponible (Chrome en Android), que es la vía rápida porque corre sobre ML Kit. Cuando no está, que es el caso de todo navegador en iPhone, cae automáticamente a [ZXing](https://github.com/zxing-js/library) compilado a WebAssembly.

Formatos leídos: EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, ITF, Codabar y QR.

## Configuración

El token **no** está en el código, porque este repositorio es público y el token es la llave de la hoja. Cada celular lo escribe una vez en la pantalla de ajustes y queda guardado en ese equipo.

La dirección del servidor sí viene puesta de fábrica, pero también se puede cambiar desde ajustes. Eso es lo que permite apuntar la misma app a la hoja de otra empresa.

## Columnas flexibles

El Apps Script lee la fila de encabezados de cada pestaña para saber dónde está cada dato. Se pueden agregar, quitar o mover columnas en la hoja sin tocar código.

Las únicas obligatorias en `Productos` son: `codigo`, `nombre` y `stock`.

## Lo que todavía no hace

- No funciona sin señal. Cada movimiento viaja a la hoja en el momento.
- No tiene usuarios ni contraseñas: quien tenga el token puede escribir.
- La hoja como base de datos aguanta bien un local; para varios clientes a la vez habría que migrar.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | La app completa: pantallas, cámara y llamadas a la API |
| `manifest.json` | Lo que permite instalarla como app en el celular |
| `sw.js` | Service worker mínimo, para que cargue con mala señal |
| `Codigo.gs` | El backend. No corre acá: va pegado a la hoja de Google |
