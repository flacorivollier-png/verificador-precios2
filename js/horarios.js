/* Planilla de horarios mensual (A4): fecha, día, llegada, salida y firma.
 * Horario corrido; los domingos salen como CERRADO. El nombre y el DNI son opcionales:
 * si están vacíos, quedan las líneas para completar a mano.
 * Se dibuja en un canvas y se arma un PDF (Compartir → Imprimir), igual que las etiquetas.
 * Usa de carteles.js: Carteles.recursos() (tipografía + logo) y Carteles.armarPDF(). */
const Horarios = (() => {
  const MM = 240 / 25.4;
  const A4 = { w: 210, h: 297 };
  const M = { x: 13, arriba: 11, abajo: 10 };
  const ANCHO = A4.w - 2 * M.x;
  const PT = 25.4 / 72;
  const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
  const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

  let opciones = { empleado: '', dni: '' };
  let pdfListo = null;
  let generacion = 0;

  const q = s => document.querySelector(s);
  const fuente = (ctx, pt, peso = 400) => { ctx.font = `${peso} ${pt * PT}px ${Carteles.FAM}, Helvetica, Arial, sans-serif`; };

  function espaciado(ctx, texto, x, y, sep, alinear = 'left') {
    const letras = [...texto];
    const anchos = letras.map(ch => ctx.measureText(ch).width);
    const total = anchos.reduce((a, b) => a + b, 0) + sep * Math.max(0, letras.length - 1);
    let cx = alinear === 'right' ? x - total : alinear === 'center' ? x - total / 2 : x;
    ctx.textAlign = 'left';
    letras.forEach((ch, i) => { ctx.fillText(ch, cx, y); cx += anchos[i] + sep; });
    return total;
  }

  function linea(ctx, x1, y1, x2, y2, grosor) {
    ctx.lineWidth = grosor;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  /** Mes elegido en la pantalla: { anio, mes (0-11) }. */
  function mesElegido() {
    const [a, m] = (q('#horariosMes').value || '').split('-').map(Number);
    const hoy = new Date();
    return a ? { anio: a, mes: m } : { anio: hoy.getFullYear(), mes: hoy.getMonth() };
  }

  function dibujar(logo, { anio, mes }) {
    const c = document.createElement('canvas');
    c.width = Math.round(A4.w * MM);
    c.height = Math.round(A4.h * MM);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.scale(MM, MM);
    ctx.fillStyle = '#111';
    ctx.strokeStyle = '#111';
    ctx.textBaseline = 'alphabetic';
    const der = M.x + ANCHO;

    // --- encabezado ---
    if (logo) {
      const alto = 14, ancho = alto * logo.naturalWidth / logo.naturalHeight;
      ctx.drawImage(logo, M.x, M.arriba, ancho, alto);
    }
    fuente(ctx, 15, 600);
    espaciado(ctx, 'PLANILLA DE HORARIOS', der, M.arriba + 7, 1.25, 'right');
    fuente(ctx, 11, 400);
    ctx.fillStyle = '#444';
    espaciado(ctx, `${MESES[mes]} ${anio}`, der, M.arriba + 13.5, 0.9, 'right');
    ctx.fillStyle = '#111';
    let y = M.arriba + 18;
    linea(ctx, M.x, y, der, y, 0.5);

    // --- empleado / DNI ---
    y += 9;
    const campo = (etiqueta, valor, x1, x2) => {
      fuente(ctx, 9.5, 400); ctx.fillStyle = '#555'; ctx.textAlign = 'left';
      ctx.fillText(etiqueta, x1, y);
      const xi = x1 + ctx.measureText(etiqueta).width + 2;
      ctx.fillStyle = '#111';
      if (valor) { fuente(ctx, 10.5, 600); ctx.fillText(valor, xi + 1, y - 0.6); }
      linea(ctx, xi, y + 1, x2, y + 1, 0.25);
    };
    const xDni = M.x + ANCHO * 0.66;
    campo('Empleado/a:', opciones.empleado.trim(), M.x, xDni - 6);
    campo('DNI:', opciones.dni.trim(), xDni, der);

    // --- tabla ---
    y += 5;
    const cols = [
      { t: 'FECHA', w: 15 }, { t: 'DÍA', w: 24 }, { t: 'LLEGADA', w: 30 }, { t: 'SALIDA', w: 30 },
      { t: 'FIRMA', w: ANCHO - 99 },
    ];
    const xs = [M.x];
    cols.forEach(cl => xs.push(xs[xs.length - 1] + cl.w));
    const altoCab = 7.5;
    ctx.fillStyle = '#eee';
    ctx.fillRect(M.x, y, ANCHO, altoCab);
    ctx.fillStyle = '#111';
    fuente(ctx, 7.2, 600);
    cols.forEach((cl, i) => espaciado(ctx, cl.t, (xs[i] + xs[i + 1]) / 2, y + altoCab / 2 + 1.2, 0.42, 'center'));
    const yTabla = y;
    y += altoCab;

    const diasMes = new Date(anio, mes + 1, 0).getDate();
    const yPie = A4.h - M.abajo - 18;                       // dónde empieza el pie con la firma
    const altoFila = Math.min(6.75, (yPie - 6 - y) / diasMes);
    for (let d = 1; d <= diasMes; d++) {
      const fecha = new Date(anio, mes, d);
      const domingo = fecha.getDay() === 0;
      if (domingo) { ctx.fillStyle = '#e9e9e9'; ctx.fillRect(M.x, y, ANCHO, altoFila); ctx.fillStyle = '#111'; }
      const yt = y + altoFila / 2 + 1.1;
      fuente(ctx, 8.8, 500); ctx.textAlign = 'center';
      ctx.fillText(`${String(d).padStart(2, '0')}/${String(mes + 1).padStart(2, '0')}`, (xs[0] + xs[1]) / 2, yt);
      fuente(ctx, 8.8, 400); ctx.textAlign = 'left';
      ctx.fillText(DIAS[fecha.getDay()], xs[1] + 2, yt);
      if (domingo) {
        fuente(ctx, 7.5, 600); ctx.fillStyle = '#555';
        espaciado(ctx, 'CERRADO', (xs[2] + xs[5]) / 2, yt, 1.05, 'center');
        ctx.fillStyle = '#111';
      }
      y += altoFila;
      linea(ctx, M.x, y, der, y, 0.25);
      // divisiones verticales de la fila (los domingos sólo fecha | día | cerrado)
      const divs = domingo ? [1, 2] : [1, 2, 3, 4];
      divs.forEach(i => linea(ctx, xs[i], y - altoFila, xs[i], y, 0.25));
    }
    // bordes exteriores y del encabezado
    ctx.lineWidth = 0.3;
    ctx.strokeRect(M.x, yTabla, ANCHO, y - yTabla);
    linea(ctx, M.x, yTabla + altoCab, der, yTabla + altoCab, 0.3);
    [1, 2, 3, 4].forEach(i => linea(ctx, xs[i], yTabla, xs[i], yTabla + altoCab, 0.3));

    // --- firma del empleado ---
    const yf = A4.h - M.abajo - 8;
    const cx = A4.w / 2;
    linea(ctx, cx - 45, yf, cx + 45, yf, 0.25);
    fuente(ctx, 8.5, 400); ctx.fillStyle = '#444';
    espaciado(ctx, 'Firma del empleado/a', cx, yf + 4.5, 0.26, 'center');
    return c;
  }

  /* ---------- preparar (el PDF tiene que estar listo antes de tocar el botón) ---------- */
  let timer = null;
  function prepararLuego() { clearTimeout(timer); timer = setTimeout(preparar, 300); }

  async function preparar() {
    const vista = q('#vista-etiquetas');
    if (!vista || !vista.classList.contains('activa')) return;
    const mia = ++generacion;
    const btn = q('#btnImprimirHorarios');
    btn.disabled = true;
    btn.textContent = '⏳ Preparando…';
    pdfListo = null;
    const logo = await Carteles.recursos();
    const m = mesElegido();
    const hoja = dibujar(logo, m);
    if (mia !== generacion) return;
    const prev = q('#previaHorarios');
    prev.innerHTML = '';
    hoja.className = 'hoja-previa';
    prev.append(hoja);
    try {
      const nombre = opciones.empleado.trim() ? ' - ' + opciones.empleado.trim() : '';
      const pdf = await Carteles.armarPDF([hoja], `Planilla de horarios ${MESES[m.mes].toLowerCase()} ${m.anio}${nombre}.pdf`);
      if (mia !== generacion) return;
      pdfListo = pdf;
      btn.disabled = false;
      btn.textContent = '🖨️ Imprimir planilla';
    } catch (err) {
      btn.textContent = '🖨️ Imprimir planilla';
      toast('No se pudo armar el PDF: ' + err.message, 5000);
    }
  }

  /** Se llama directo desde el toque (iOS exige compartir sin esperas). */
  function imprimir() {
    if (!pdfListo) { toast('Esperá un segundo, se está preparando la planilla…'); return; }
    const pdf = pdfListo;
    try {
      if (navigator.canShare && navigator.canShare({ files: [pdf] })) {
        navigator.share({ files: [pdf] }).catch(e => { if (!e || e.name !== 'AbortError') abrirPDF(pdf); });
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
  }

  /* ---------- pantalla ---------- */
  function llenarMeses() {
    const sel = q('#horariosMes');
    const hoy = new Date();
    sel.innerHTML = '';
    for (let k = -1; k <= 2; k++) {
      const d = new Date(hoy.getFullYear(), hoy.getMonth() + k, 1);
      const o = document.createElement('option');
      o.value = `${d.getFullYear()}-${d.getMonth()}`;
      o.textContent = `${MESES[d.getMonth()].charAt(0)}${MESES[d.getMonth()].slice(1).toLowerCase()} ${d.getFullYear()}`
        + (k === 0 ? ' (este mes)' : k === 1 ? ' (próximo)' : '');
      if (k === 0) o.selected = true;
      sel.append(o);
    }
  }

  function render() {
    if (!q('#horariosMes').options.length) llenarMeses();
    q('#horariosEmpleado').value = opciones.empleado;
    q('#horariosDni').value = opciones.dni;
    preparar();
  }

  async function cargar() {
    const o = await DB.getMeta('horarios');
    if (o) opciones = { ...opciones, ...o };
  }

  function conectar() {
    llenarMeses();
    const guardar = () => {
      opciones = { empleado: q('#horariosEmpleado').value, dni: q('#horariosDni').value };
      DB.setMeta('horarios', opciones).catch(() => {});
      prepararLuego();
    };
    q('#horariosEmpleado').addEventListener('input', guardar);
    q('#horariosDni').addEventListener('input', guardar);
    q('#horariosMes').addEventListener('change', prepararLuego);
    q('#btnImprimirHorarios').addEventListener('click', imprimir);
  }

  return { cargar, conectar, render };
})();
