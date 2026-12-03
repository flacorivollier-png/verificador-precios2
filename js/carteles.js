/* Carteles de promoción de media hoja A4 (dos por hoja, para cortar).
 * La descripción y el precio se editan sólo para el cartel (no cambian la lista ni la ficha).
 * Igual que las etiquetas: la hoja se dibuja en un canvas y se arma un PDF que se abre con
 * Compartir → Imprimir (window.print() no funciona en la app agregada a la pantalla de inicio).
 * Usa de app.js: h, toast, formatearPrecio, porCodigo, fichas; de importar.js: Importar.parsearPrecio. */
const Carteles = (() => {
  const MM = 240 / 25.4;                      // 240 dpi → píxeles por milímetro
  const A4 = { w: 210, h: 297 };
  const C = { w: 210, h: 148.5 };             // un cartel = media hoja apaisada
  const PT = 25.4 / 72;                       // 1 punto tipográfico en mm
  const FAM = 'GuilleMontserrat';
  const RESPALDO = 'Helvetica, Arial, sans-serif';

  let cola = [];                              // [{ codigo, descripcion, detalle, precio, anterior, mostrarAnterior }]
  let pdfListo = null;
  let generacion = 0;
  let logo = null;
  let fuentesListas = null;
  let editando = null;                        // { indice | null, item }

  const q = s => document.querySelector(s);
  const fuente = (ctx, pt, peso = 400) => { ctx.font = `${peso} ${pt * PT}px ${FAM}, ${RESPALDO}`; };

  /* ---------- recursos ---------- */
  function cargarFuentes() {
    if (fuentesListas) return fuentesListas;
    if (!window.FontFace || !document.fonts) return (fuentesListas = Promise.resolve());
    fuentesListas = Promise.all([400, 500, 600].map(w =>
      new FontFace(FAM, `url(vendor/fonts/montserrat-latin-${w}-normal.woff2)`, { weight: String(w) })
        .load().then(f => document.fonts.add(f)).catch(() => {})));
    return fuentesListas;
  }

  function cargarLogo() {
    if (logo) return Promise.resolve(logo);
    return new Promise(res => {
      const img = new Image();
      img.onload = () => { logo = img; res(img); };
      img.onerror = () => res(null);
      img.src = 'icons/logo-etiqueta.png';
    });
  }

  const listos = () => Promise.all([cargarFuentes(), cargarLogo()]);

  /* ---------- dibujo ---------- */
  /** Texto con espaciado entre letras, centrado en x. Devuelve el ancho. */
  function centrado(ctx, texto, x, y, sep) {
    const letras = [...texto];
    const anchos = letras.map(ch => ctx.measureText(ch).width);
    const total = anchos.reduce((a, b) => a + b, 0) + sep * Math.max(0, letras.length - 1);
    let cx = x - total / 2;
    ctx.textAlign = 'left';
    letras.forEach((ch, i) => { ctx.fillText(ch, cx, y); cx += anchos[i] + sep; });
    return total;
  }

  function anchoEspaciado(ctx, texto, sep) {
    const letras = [...texto];
    return letras.reduce((s, ch) => s + ctx.measureText(ch).width, 0) + sep * Math.max(0, letras.length - 1);
  }

  /** Corta en renglones que entren en `ancho` (con espaciado entre letras). */
  function renglones(ctx, texto, ancho, sep) {
    const palabras = String(texto || '').split(/\s+/).filter(Boolean);
    const out = [];
    let linea = '';
    palabras.forEach(p => {
      const prueba = linea ? linea + ' ' + p : p;
      if (!linea || anchoEspaciado(ctx, prueba, sep) <= ancho) linea = prueba;
      else { out.push(linea); linea = p; }
    });
    if (linea) out.push(linea);
    return out;
  }

  function partesPrecio(v) {
    const [entero, dec] = Number(v || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).split(',');
    return { entero, dec: dec === '00' ? '' : dec };
  }

  /** Dibuja un cartel con su esquina superior izquierda en (x, y), en milímetros. */
  function dibujarCartel(ctx, x, y, item) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#111';
    ctx.strokeStyle = '#111';
    ctx.textBaseline = 'alphabetic';
    const cx = C.w / 2;

    // marco doble
    ctx.lineWidth = 0.5;
    ctx.strokeRect(7.25, 7.25, C.w - 14.5, C.h - 14.5);
    ctx.lineWidth = 0.2;
    ctx.strokeRect(9.15, 9.15, C.w - 18.3, C.h - 18.3);

    // logo
    let yy = 16;
    if (logo) {
      const alto = 15, ancho = alto * logo.naturalWidth / logo.naturalHeight;
      ctx.drawImage(logo, cx - ancho / 2, yy, ancho, alto);
      yy += alto;
    }

    // — PROMOCIÓN —
    yy += 8.5;
    fuente(ctx, 12, 600);
    const wt = centrado(ctx, 'PROMOCIÓN', cx, yy, 1.85);
    ctx.lineWidth = 0.3;
    const yl = yy - 12 * PT * 0.36;
    ctx.beginPath();
    ctx.moveTo(cx - wt / 2 - 5 - 22, yl); ctx.lineTo(cx - wt / 2 - 5, yl);
    ctx.moveTo(cx + wt / 2 + 5, yl); ctx.lineTo(cx + wt / 2 + 5 + 22, yl);
    ctx.stroke();

    // descripción (hasta 2 renglones; achica la letra si no entra)
    const desc = String(item.descripcion || '').toUpperCase();
    let tam = 20, lineas;
    for (; tam >= 12; tam -= 1) {
      fuente(ctx, tam, 500);
      lineas = renglones(ctx, desc, 172, tam * PT * 0.15);
      if (lineas.length <= 2) break;
    }
    lineas = lineas.slice(0, 2);
    const altoLinea = tam * PT * 1.2;
    yy += 4 + tam * PT;
    lineas.forEach((l, i) => centrado(ctx, l, cx, yy + i * altoLinea, tam * PT * 0.15));
    yy += (lineas.length - 1) * altoLinea;

    // detalle
    const detalle = String(item.detalle || '').trim().toUpperCase();
    if (detalle) {
      yy += 6;
      fuente(ctx, 11, 400);
      ctx.fillStyle = '#555';
      centrado(ctx, detalle, cx, yy, 0.8);
      ctx.fillStyle = '#111';
    }

    // precio anterior (opcional)
    if (item.mostrarAnterior && item.anterior) {
      yy += 8;
      fuente(ctx, 14, 400);
      ctx.fillStyle = '#555';
      const txt = 'ANTES ' + formatearPrecio({ precio: item.anterior });
      const w = centrado(ctx, txt, cx, yy, 0.4);
      const wa = anchoEspaciado(ctx, 'ANTES ', 0.4);
      ctx.lineWidth = 0.35; ctx.strokeStyle = '#555';
      ctx.beginPath(); ctx.moveTo(cx - w / 2 + wa, yy - 14 * PT * 0.3); ctx.lineTo(cx + w / 2, yy - 14 * PT * 0.3); ctx.stroke();
      ctx.fillStyle = '#111'; ctx.strokeStyle = '#111';
    }

    // precio de promoción, grande y centrado
    const { entero, dec } = partesPrecio(item.precio);
    let tp = 118;
    const sepP = -0.53;
    const medir = () => {
      fuente(ctx, tp, 400); const we = anchoEspaciado(ctx, entero, sepP * tp / 118);
      fuente(ctx, tp * 0.34, 400); const wm = ctx.measureText('$').width;
      const wd = dec ? ctx.measureText(dec).width : 0;
      return { we, wm, wd, total: wm + 2.5 + we + (dec ? 1.5 + wd : 0) };
    };
    let m = medir();
    const libreAbajo = C.h - 14 - (yy + 6);          // alto disponible hasta el código
    while ((m.total > 178 || tp * PT * 0.74 > libreAbajo - 4) && tp > 40) { tp -= 4; m = medir(); }
    // centrado verticalmente en el espacio libre entre el texto y el código
    const arriba = yy + 4, abajo = C.h - 22;
    const cap = tp * PT * 0.72;
    const base = Math.min(abajo, arriba + (abajo - arriba + cap) / 2);
    let px = cx - m.total / 2;
    const chico = tp * 0.34;
    const arribaChico = base - tp * PT * 0.72 + chico * PT * 0.72;   // tope alineado con el de los números
    fuente(ctx, chico, 400); ctx.textAlign = 'left';
    ctx.fillText('$', px, arribaChico);
    px += m.wm + 2.5;
    fuente(ctx, tp, 400);
    [...entero].forEach(ch => { ctx.fillText(ch, px, base); px += ctx.measureText(ch).width + sepP * tp / 118; });
    if (dec) {
      px += 1.5 - sepP * tp / 118;
      fuente(ctx, chico, 400);
      ctx.fillText(dec, px, arribaChico);
      ctx.lineWidth = 0.4;
      ctx.beginPath(); ctx.moveTo(px, arribaChico + 2); ctx.lineTo(px + m.wd, arribaChico + 2); ctx.stroke();
    }

    // código abajo (legible al imprimir)
    fuente(ctx, 10, 500);
    ctx.fillStyle = '#222';
    centrado(ctx, String(item.codigo || ''), cx, C.h - 13.5, 0.5);
    ctx.restore();
  }

  function nuevaHoja() {
    const c = document.createElement('canvas');
    c.width = Math.round(A4.w * MM);
    c.height = Math.round(A4.h * MM);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.scale(MM, MM);
    return { c, ctx };
  }

  function dibujarHoja(items) {
    const { c, ctx } = nuevaHoja();
    items.forEach((it, i) => dibujarCartel(ctx, 0, i * C.h, it));
    // línea de corte
    ctx.setLineDash([1.5, 1.2]);
    ctx.strokeStyle = '#aaa'; ctx.lineWidth = 0.25;
    ctx.beginPath(); ctx.moveTo(0, C.h); ctx.lineTo(A4.w, C.h); ctx.stroke();
    ctx.setLineDash([]);
    return c;
  }

  /** Vista previa de un solo cartel en un canvas chico. */
  function dibujarPrevia(canvas, item) {
    const ancho = canvas.clientWidth || 340;
    const k = (ancho * (window.devicePixelRatio || 1)) / C.w;
    canvas.width = Math.round(C.w * k);
    canvas.height = Math.round(C.h * k);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(k, k);
    dibujarCartel(ctx, 0, 0, item);
  }

  /* ---------- PDF (una imagen JPEG por hoja) ---------- */
  function aJPEG(canvas) {
    return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('No se pudo armar la hoja'))), 'image/jpeg', 0.92));
  }

  async function armarPDF(canvases, nombre) {
    const enc = new TextEncoder();
    const partes = [];
    const offsets = [];
    let largo = 0;
    const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; partes.push(b); largo += b.length; };
    const obj = (n, cuerpo) => { offsets[n] = largo; add(`${n} 0 obj\n`); cuerpo(); add('\nendobj\n'); };
    const W = 595.28, H = 841.89;
    const n = canvases.length;
    const idPag = i => 3 + i * 3;
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, () => add('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => add(`<< /Type /Pages /Count ${n} /Kids [${canvases.map((_, i) => idPag(i) + ' 0 R').join(' ')}] >>`));
    for (let i = 0; i < n; i++) {
      const c = canvases[i];
      const jpg = new Uint8Array(await (await aJPEG(c)).arrayBuffer());
      const p = idPag(i);
      obj(p, () => add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`));
      const contenido = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
      obj(p + 1, () => add(`<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`));
      obj(p + 2, () => {
        add(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
        add(jpg);
        add('\nendstream');
      });
    }
    const total = 3 + n * 3;
    const xref = largo;
    let tabla = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let i = 1; i < total; i++) tabla += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    add(tabla + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new File(partes, nombre, { type: 'application/pdf' });
  }

  /* ---------- cola ---------- */
  async function cargar() {
    cola = (await DB.getMeta('carteles')) || [];
  }

  async function guardar() {
    pdfListo = null;
    await DB.setMeta('carteles', cola);
  }

  /* ---------- diálogo ---------- */
  function leerDialogo() {
    const it = editando.item;
    it.descripcion = q('#cartelDescripcion').value.trim();
    it.detalle = q('#cartelDetalle').value.trim();
    const v = Importar.parsearPrecio(q('#cartelPrecio').value);
    it.precio = v != null ? v : 0;
    it.mostrarAnterior = q('#cartelAnterior').checked;
    return it;
  }

  let timerPrevia = null;
  function refrescarPrevia() {
    clearTimeout(timerPrevia);
    timerPrevia = setTimeout(() => { if (editando) dibujarPrevia(q('#cartelPrevia'), leerDialogo()); }, 120);
  }

  /** Abre la pantalla para armar un cartel nuevo desde un producto. */
  async function nuevo(p) {
    const f = fichas.get(p.codigo);
    abrir({
      indice: null,
      item: {
        codigo: p.codigo,
        descripcion: p.nombre || '',
        // la presentación de Servisoft a veces es sólo un número (1, 11…): eso no va al cartel
        detalle: /[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(p.presentacion || '') ? p.presentacion : '',
        precio: p.precio != null ? p.precio : 0,
        anterior: p.precio != null ? p.precio : null,
        mostrarAnterior: false,
      },
      nombreLista: p.nombre || '',
      precioLista: p.precio,
      descripcionFicha: f && f.descripcion,
    });
  }

  function editar(i) {
    const it = cola[i];
    const p = porCodigo.get(it.codigo) || {};
    abrir({ indice: i, item: { ...it }, nombreLista: p.nombre || it.descripcion, precioLista: p.precio });
  }

  async function abrir(e) {
    editando = e;
    const it = e.item;
    q('#cartelProducto').textContent = `${e.nombreLista} · ${it.codigo}`;
    q('#cartelDescripcion').value = it.descripcion;
    q('#cartelNombreLista').textContent = 'En la lista: ' + (e.nombreLista || '—');
    q('#cartelDetalle').value = it.detalle;
    q('#cartelPrecio').value = it.precio ? it.precio.toLocaleString('es-AR', { maximumFractionDigits: 2 }) : '';
    q('#cartelPrecioLista').textContent = 'Precio en la lista: ' + (e.precioLista != null ? formatearPrecio({ precio: e.precioLista }) : '—');
    q('#cartelAnterior').checked = !!it.mostrarAnterior;
    q('#cartelAnterior').disabled = !it.anterior;
    q('#btnCartelAgregar').textContent = e.indice == null ? 'Agregar a la hoja' : 'Guardar cambios';
    const dlg = q('#dlgCartel');
    dlg.returnValue = '';
    dlg.showModal();
    await listos();
    dibujarPrevia(q('#cartelPrevia'), leerDialogo());
  }

  async function alCerrarDialogo() {
    const dlg = q('#dlgCartel');
    const e = editando;
    if (e && dlg.returnValue === 'agregar') leerDialogo();
    editando = null;
    clearTimeout(timerPrevia);
    if (!e || dlg.returnValue !== 'agregar') return;
    const it = e.item;
    if (!it.descripcion) it.descripcion = e.nombreLista || '';
    if (e.indice == null) cola.push(it); else cola[e.indice] = it;
    await guardar();
    if (e.indice == null) {
      const enHoja = cola.length % 2 || 2;
      toast(enHoja === 2 ? '📣 ¡Hoja de carteles completa! Andá a 🏷️ Etiquetas para imprimir' : '📣 Cartel agregado · falta 1 para completar la hoja', 3500);
    } else toast('Cartel actualizado');
    render();
  }

  /* ---------- pantalla (dentro de Etiquetas) ---------- */
  async function render() {
    const vista = q('#vista-etiquetas');
    if (!vista || !vista.classList.contains('activa')) return;
    const n = cola.length;
    q('#estadoCarteles').textContent = !n
      ? 'No hay carteles. Buscá un producto y tocá “📣 Cartel de promoción”. Entran 2 por hoja A4 (se corta por la mitad).'
      : `${n} cartel${n === 1 ? '' : 'es'} · ${Math.ceil(n / 2)} hoja${Math.ceil(n / 2) === 1 ? '' : 's'}${n % 2 ? ' (la última con medio espacio libre)' : ''}.`;
    q('#btnVaciarCarteles').disabled = !n;

    const ul = q('#listaCarteles');
    ul.innerHTML = '';
    cola.forEach((it, i) => {
      const quitar = h('button', { class: 'btn btn-gris quitar-et', type: 'button', 'aria-label': 'Quitar', onclick: async ev => { ev.stopPropagation(); cola.splice(i, 1); await guardar(); render(); } }, '✕');
      ul.append(h('li', { onclick: () => editar(i) },
        h('div', { class: 'mini vacia' }, '📣'),
        h('div', { class: 'txt' }, h('div', { class: 'n' }, it.descripcion), h('div', { class: 'c' }, 'Tocá para editar · ' + it.codigo)),
        h('div', { class: 'p' }, formatearPrecio({ precio: it.precio })),
        quitar));
    });

    // dibujar hojas y dejar el PDF preparado (iOS exige compartir apenas se toca el botón)
    const mia = ++generacion;
    const btn = q('#btnImprimirCarteles');
    btn.disabled = true;
    btn.textContent = n ? '⏳ Preparando…' : '🖨️ Imprimir carteles';
    pdfListo = null;
    const prev = q('#previaCarteles');
    if (!n) { prev.innerHTML = ''; return; }
    await listos();
    const hojas = [];
    for (let i = 0; i < n; i += 2) hojas.push(dibujarHoja(cola.slice(i, i + 2)));
    if (mia !== generacion) return;
    prev.innerHTML = '';
    hojas.forEach(c => { c.className = 'hoja-previa'; prev.append(c); });
    try {
      const fecha = new Date().toISOString().slice(0, 10);
      const pdf = await armarPDF(hojas, `carteles-promocion-${fecha}.pdf`);
      if (mia !== generacion) return;
      pdfListo = pdf;
      btn.disabled = false;
      btn.textContent = '🖨️ Imprimir carteles';
    } catch (err) {
      btn.textContent = '🖨️ Imprimir carteles';
      toast('No se pudo armar el PDF: ' + err.message, 5000);
    }
  }

  function preguntarVaciar() {
    setTimeout(() => {
      if (confirm('¿Se imprimieron bien los carteles? Tocá Aceptar para vaciar la lista.')) vaciar(false);
    }, 400);
  }

  /** Se llama directo desde el toque (sin esperas antes de compartir). */
  function imprimir() {
    if (!pdfListo) { toast('Esperá un segundo, se está preparando la hoja…'); return; }
    const pdf = pdfListo;
    try {
      if (navigator.canShare && navigator.canShare({ files: [pdf] })) {
        navigator.share({ files: [pdf] }).then(preguntarVaciar)
          .catch(e => { if (!e || e.name !== 'AbortError') abrirPDF(pdf); });
        return;
      }
    } catch (e) { /* sigue abajo */ }
    abrirPDF(pdf);
  }

  function abrirPDF(pdf) {
    const url = URL.createObjectURL(pdf);
    const a = document.createElement('a');
    a.href = url; a.download = pdf.name; a.target = '_blank';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    preguntarVaciar();
  }

  async function vaciar(preguntar = true) {
    if (!cola.length) return;
    if (preguntar && !confirm(`¿Sacar los ${cola.length} carteles?`)) return;
    cola = [];
    await guardar();
    render();
  }

  function conectar() {
    ['#cartelDescripcion', '#cartelDetalle', '#cartelPrecio'].forEach(id => q(id).addEventListener('input', refrescarPrevia));
    q('#cartelAnterior').addEventListener('change', refrescarPrevia);
    q('#dlgCartel').addEventListener('close', alCerrarDialogo);
    q('#btnImprimirCarteles').addEventListener('click', imprimir);
    q('#btnVaciarCarteles').addEventListener('click', () => vaciar(true));
  }

  /** Recursos compartidos con otras impresiones (planilla de horarios). */
  const recursos = () => listos().then(() => logo);

  return { cargar, conectar, render, nuevo, recursos, armarPDF, FAM };
})();
