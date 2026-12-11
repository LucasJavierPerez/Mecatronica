# Estación de clasificación con PLC

Simulador 3D interactivo de una estación de clasificación controlada por un PLC (notación Siemens), pensado como
herramienta didáctica para la materia Automatización Industrial de la Tecnicatura Superior en Mecatrónica.

La estación se mueve a partir del programa ladder que se ejecuta en vivo: cada contacto y bobina se ilumina al mismo
tiempo que actúan los sensores y los cilindros.

## Abrir la página

Abrí `docs/index.html` en el navegador (funciona sin conexión), o la versión publicada en GitHub Pages (una vez publicada): https://lucasjavierperez.github.io/Mecatronica/

## Compilar

```
npm run setup   # una sola vez: dependencias del kit teardown
npm test        # tests del núcleo (PLC, planta, simulación)
npm run site    # compila la página y la copia a docs/index.html
```

Diseño: `docs/specs/2026-12-10-plc-sorting-station-design.md`. Plan: `docs/superpowers/plans/`.
