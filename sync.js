const fs = require('fs');

const BASE_URL = 'https://losmejoresuniformesb.com/products.json';
// Cambia a false si prefieres ocultar por completo los productos sin stock
const MOSTRAR_AGOTADOS = true;

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchPage(page, attempt = 1) {
  const res = await fetch(`${BASE_URL}?limit=250&page=${page}`, {
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });

  if (res.status === 429 && attempt <= 4) {
    console.log(`Límite de velocidad en página ${page}, reintentando...`);
    await sleep(2000 * attempt);
    return fetchPage(page, attempt + 1);
  }

  if (res.status === 400) {
    console.log(`Tope de paginación alcanzado en página ${page}.`);
    return [];
  }

  if (!res.ok) throw new Error(`Error HTTP ${res.status} en página ${page}`);
  const data = await res.json();
  return data.products || [];
}

async function fetchAllProducts() {
  const byId = new Map();

  for (let page = 1; page <= 100; page++) {
    const products = await fetchPage(page);
    console.log(`Página ${page}: ${products.length} productos`);
    if (products.length === 0) break;

    let added = 0;
    for (const p of products) {
      if (!byId.has(p.id)) {
        byId.set(p.id, p);
        added++;
      }
    }
    if (added === 0) break;

    await sleep(400);
  }

  return Array.from(byId.values());
}

async function run() {
  const rawProducts = await fetchAllProducts();
  let ocultos = 0;
  let sinFoto = 0;
  let agotadosOmitidos = 0;

  const cleaned = [];

  for (const p of rawProducts) {
    if (!p.title || /\(oculto\)/i.test(p.title)) {
      ocultos++;
      continue;
    }

    const images = (p.images || []).map(img => img.src).filter(Boolean);
    if (images.length === 0) {
      sinFoto++;
      continue;
    }

    const availableVariants = (p.variants || [])
      .filter(v => v.available === true)
      .map(v => ({
        label: v.title === 'Default Title' ? 'Única' : v.title,
        talla: v.option1 || 'Única',
        color: v.option2 || null
      }));

    let finalVariants = availableVariants;

    if (finalVariants.length === 0) {
      if (!MOSTRAR_AGOTADOS) {
        agotadosOmitidos++;
        continue;
      }
      finalVariants = [{ label: 'Consultar disponibilidad', talla: 'Consultar', color: null }];
    }

    const rawCategory = (p.product_type || 'Otros').replace(/^\d+\s*-\s*/, '').trim();

    cleaned.push({
      id: p.id,
      title: p.title.replace(/losmejoresuniformesb\.com/gi, '').trim(),
      category: rawCategory || 'Otros',
      images,
      variants: finalVariants
    });
  }

  console.log(
    `Resumen -> Descargados: ${rawProducts.length} | Ocultos: ${ocultos} | Sin foto: ${sinFoto} | Agotados omitidos: ${agotadosOmitidos} | Publicados: ${cleaned.length}`
  );

  let previous = '';
  if (fs.existsSync('catalogo.json')) {
    try {
      previous = JSON.stringify(JSON.parse(fs.readFileSync('catalogo.json', 'utf8')).products);
    } catch {}
  }

  if (previous === JSON.stringify(cleaned)) {
    console.log('Sin cambios en el catálogo.');
    return;
  }

  const output = {
    updated_at: new Date().toISOString(),
    total: cleaned.length,
    products: cleaned
  };

  fs.writeFileSync('catalogo.json', JSON.stringify(output, null, 2), 'utf8');
  console.log(`Catálogo actualizado: ${cleaned.length} productos publicados.`);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
