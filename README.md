# Кресло «Полдень»: 3D-конфигуратор

Посмотреть: https://ernlsssddd.github.io/kreslo-3d/

React + Three.js (React Three Fiber, Drei). Модель и текстуры процедурные, внешних файлов и бэкенда нет.

| Команда | Что делает |
| --- | --- |
| `npm run dev` | запуск на http://localhost:5180 |
| `npm run build` | готовый сайт в папке `dist` |
| `npm run test:ui` | проверка в Playwright (нужны запущенный `dev` и установленный Chrome) |
| `npm run textures` | пересобрать текстуры |

Цены, сроки, цвета и размеры: `src/config.ts`. Все значения вымышленные.
В `scripts/check-ui.mjs` ожидаемые цены записаны отдельно: после смены прайса поправьте и там.

Форма кресла: `src/three/geometry.ts`. Свет: `src/three/Lighting.tsx`. PDF: `src/export/spec.ts`.
