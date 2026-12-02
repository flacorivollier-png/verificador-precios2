/* Cuenta: sumar varios productos para decirle al cliente cuánto sale todo junto. */
const Cuenta = (() => {
  let items = [];   // [{ codigo, nombre, precio, precioTexto, cant }]

  const q = s => document.querySelector(s);

  async function cargar() {
    items = (await DB.getMeta('cuenta')) || [];
    actualizarContador();
  }

  async function guardar() {
    await DB.setMeta('cuenta', items);
    actualizarContador();
    document.dispatchEvent(new Event('cuenta-cambio'));
  }

  /** Datos actuales (si se cargó una lista nueva, toma el precio nuevo). */
  function datos(it) {
    const p = (typeof porCodigo !== 'undefined' && porCodigo.get(it.codigo)) || it;
    return { codigo: it.codigo, nombre: p.nombre, precio: p.precio, precioTexto: p.precioTexto, cant: it.cant };
  }

  function totales() {
    let total = 0, sinPrecio = 0, unidades = 0;
    items.forEach(it => {
      const d = datos(it);
      unidades += d.cant;
      if (d.precio == null) sinPrecio++;
      else total += d.precio * d.cant;
    });
    total = Math.round(total * 100) / 100;
    return { total, sinPrecio, unidades };
  }

  async function agregar(p) {
    const ya = items.find(it => it.codigo === p.codigo);
    if (ya) ya.cant++;
    else items.push({ codigo: p.codigo, nombre: p.nombre || '', precio: p.precio, precioTexto: p.precioTexto || '', cant: 1 });
    await guardar();
    const t = totales();
    toast(`➕ Sumado · ${t.unidades} producto${t.unidades === 1 ? '' : 's'} · Total ${formatearPrecio({ precio: t.total })}`, 2500);
  }

  async function cambiar(i, delta) {
    items[i].cant += delta;
    if (items[i].cant <= 0) items.splice(i, 1);
    await guardar();
    render();
  }

  /** Cantidad escrita a mano. 0 = quitar el producto; vacío o inválido = deja la que estaba. */
  async function fijar(i, texto) {
    const n = parseInt(String(texto).replace(/\D/g, ''), 10);
    if (isNaN(n)) { render(); return; }
    if (n <= 0) {
      if (confirm(`¿Quitar “${datos(items[i]).nombre || items[i].codigo}” de la cuenta?`)) items.splice(i, 1);
      else { render(); return; }
    } else items[i].cant = Math.min(n, 99999);
    await guardar();
    render();
  }

  async function vaciar() {
    if (!items.length) return;
    if (!confirm('¿Empezar una cuenta nueva? Se borran los productos sumados.')) return;
    items = [];
    document.dispatchEvent(new Event('cuenta-vaciada'));
    await guardar();
    render();
  }

  function actualizarContador() {
    const b = q('#badgeCuenta');
    if (!b) return;
    const n = items.reduce((s, it) => s + it.cant, 0);
    b.textContent = n;
    b.classList.toggle('oculto', !n);
  }

  const pct = () => String(configPrecios.efectivo).replace('.', ',');

  function render() {
    const vista = q('#vista-cuenta');
    if (!vista || !vista.classList.contains('activa')) return;
    const t = totales();

    const caja = q('#totalCuenta');
    caja.innerHTML = '';
    caja.append(
      h('div', { class: 'precio-etiqueta' }, t.unidades ? `TOTAL · ${t.unidades} producto${t.unidades === 1 ? '' : 's'}` : 'TOTAL'),
      h('div', { class: 'precio' }, precioElegante({ precio: t.total })));
    if (t.unidades && configPrecios.efectivo > 0) {
      caja.append(h('div', { class: 'precio-extra' },
        h('div', { class: 'efectivo' }, '💵 Efectivo', precioElegante({ precio: precioEfectivo(t.total) }), h('small', null, `-${pct()}%`))));
    }
    if (t.sinPrecio) caja.append(h('div', { class: 'aviso-cuenta' }, `⚠️ ${t.sinPrecio} producto${t.sinPrecio === 1 ? '' : 's'} sin precio no se suma${t.sinPrecio === 1 ? '' : 'n'}`));

    q('#ayudaCuenta').classList.toggle('oculto', !!items.length);
    q('#btnCompartirCuenta').disabled = !items.length;
    q('#btnVaciarCuenta').disabled = !items.length;

    const ul = q('#listaCuenta');
    ul.innerHTML = '';
    items.forEach((it, i) => {
      const d = datos(it);
      const sub = d.precio == null ? (d.precioTexto || '—') : formatearPrecio({ precio: Math.round(d.precio * d.cant * 100) / 100 });
      ul.append(h('li', { class: 'item-cuenta' },
        h('div', { class: 'txt' },
          h('div', { class: 'n' }, d.nombre || '(sin nombre)'),
          h('div', { class: 'c' }, d.precio == null ? d.codigo : `${formatearPrecio(d)} c/u · ${d.codigo}`)),
        h('div', { class: 'cant' },
          h('button', { type: 'button', class: 'btn-cant', 'aria-label': 'Uno menos', onclick: () => cambiar(i, -1) }, '−'),
          (() => {
            const inp = h('input', {
              class: 'cant-input', type: 'text', inputmode: 'numeric', pattern: '[0-9]*', enterkeyhint: 'done',
              value: String(d.cant), 'aria-label': 'Cantidad', autocomplete: 'off',
            });
            inp.addEventListener('focus', () => setTimeout(() => inp.select(), 0));
            inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') inp.blur(); });
            inp.addEventListener('change', () => fijar(i, inp.value));
            return inp;
          })(),
          h('button', { type: 'button', class: 'btn-cant', 'aria-label': 'Uno más', onclick: () => cambiar(i, 1) }, '+')),
        h('div', { class: 'p sub' }, sub)));
    });
  }

  function compartir() {
    if (!items.length) return;
    const t = totales();
    const lineas = ['🛍️ *Guille Deco Bazar*', ''];
    items.forEach(it => {
      const d = datos(it);
      const sub = d.precio == null ? (d.precioTexto || 'sin precio') : formatearPrecio({ precio: Math.round(d.precio * d.cant * 100) / 100 });
      lineas.push(`• ${d.cant} × ${d.nombre || d.codigo}: ${sub}`);
    });
    lineas.push('', `*Total: ${formatearPrecio({ precio: t.total })}*`);
    if (configPrecios.efectivo > 0) lineas.push(`💵 Efectivo: ${formatearPrecio({ precio: precioEfectivo(t.total) })} (${pct()}% off)`);
    const texto = lineas.join('\n');
    if (navigator.share) navigator.share({ text: texto }).catch(() => {});
    else window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank');
  }

  function conectar() {
    q('#btnCompartirCuenta').addEventListener('click', compartir);
    q('#btnVaciarCuenta').addEventListener('click', vaciar);
  }

  /** Productos de la cuenta con sus datos actuales (para el presupuesto). */
  const lista = () => items.map(datos);

  return { cargar, agregar, render, conectar, lista, totales };
})();
