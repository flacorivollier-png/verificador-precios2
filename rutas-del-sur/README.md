# Rutas del Sur — Simulador de camiones argentino

Juego 3D para el navegador del celular (pensado para iPhone 11, en horizontal), de manejo de camiones por rutas argentinas reales: de **Ushuaia a La Quiaca**.

Es un juego independiente: no toca nada del verificador de precios.

## Cómo jugar

- Abrí `index.html` desde un servidor web (por ejemplo GitHub Pages o `python3 -m http.server` dentro de esta carpeta).
- En el iPhone: Safari → Compartir → **Agregar a pantalla de inicio** para jugar a pantalla completa.
- La partida se guarda sola en el dispositivo.

## Qué incluye

- **193 localidades reales** (ciudades, parajes, pasos fronterizos y puertos de balsa) con su altura y población aproximadas.
- **~28.800 km de rutas** en 248 tramos: RN 3, RN 40 (con los tramos de ripio de Bajo Caracoles, Molinos, Cachi y Abra del Acay), RN 9, RN 7 hasta el Cristo Redentor, RN 22, RN 23, RN 14, RN 12, RN 34, RN 52 hasta Paso de Jama, RN 68 por la Quebrada de las Conchas, RP 307 a Tafí del Valle, autopistas Rosario–Córdoba y Buenos Aires–Rosario, y muchas más.
- **Puentes reales**: Rosario–Victoria, Zárate–Brazo Largo (sus dos puentes atirantados), General Belgrano (Chaco–Corrientes), Neuquén–Cipolletti, sobre los ríos Negro, Colorado, Santa Cruz, Chubut, Gallegos, Grande, Salado y Dulce. También el **Túnel Subfluvial** Santa Fe–Paraná.
- **Balsa** por el Estrecho de Magallanes (Punta Delgada – Bahía Azul), pasando por Chile para llegar a Tierra del Fuego, como en la vida real.
- **Paisajes por región**: bosque fueguino, estepa patagónica con viento y molinos eólicos, bosques andinos y lagos (Nahuel Huapi, Lago Argentino, Viedma, Fagnano), viñedos y álamos de Cuyo, la Puna con salinas, quebradas de colores con cardones, yungas, Chaco, Litoral con palmeras, selva misionera y la llanura pampeana con campos sembrados y vacas.
- **Mecánicas**: mercado de cargas por región (lana, vino, petróleo, soja, yerba, litio…), 6 tipos de semirremolque, combustible con precio por región, daño y taller, cansancio y descanso, multas por radar y controles policiales (luces bajas obligatorias), peajes en autopistas, banco con préstamos, concesionaria con 4 camiones, pintura, logros y ciudades por descubrir.
- Día y noche, lluvia y nieve, pérdida de potencia por la altura, ripio con menos agarre, tránsito con autos, camionetas, colectivos y camiones.

## Controles

- Celular: botones ◀ ▶ (o volante deslizante / inclinar el celu en Ajustes), ACELERAR, FRENO, D/R/N, freno de mano, cámaras, luces, bocina y mapa.
- Teclado: flechas o WASD, espacio (freno), C (cámara), L (luces), M (mapa), R (marcha), E (acción), H (bocina).

## Técnico

- Sin dependencias externas en tiempo de ejecución: Three.js r160 está incluido en `lib/` (licencia MIT en `lib/THREE-LICENSE`).
- Escala horizontal 1:66 (15 m de juego por km real) y reloj del juego acelerado en la misma proporción, así un viaje real de 1 hora dura ~54 segundos.
- El relieve se genera a partir de la altura real de las ciudades más la Cordillera, las sierras de Córdoba, Ventania y Tandilia. Las curvas de las rutas se generan según lo montañoso del terreno; el trazado general sigue el recorrido real entre localidades.
- Cielo físico (modelo de Preetham, `lib/Sky.js` de los ejemplos de Three.js, licencia MIT) con nubes, iluminación PBR con reflejos del cielo, suelo con roca en las laderas, árboles y pasto con follaje pintado y movido por el viento.
