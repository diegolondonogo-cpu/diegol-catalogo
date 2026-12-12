const fs = require('fs');

const BASE_URL = 'https://losmejoresuniformesb.com/collections/all/products.json';

async function fetchAllProducts() {
  let allProducts = [];
  for (let page = 1; page <= 30; page++) {
    const res = await fetch(`${BASE_URL}?limit=250&page=${page}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    if (!res.ok) throw new Error(`Error HTTP ${res.status} en página ${page}`);
    const data = await res.json();
    if (!data.products || data.products.length === 0) break;
    allProducts = allProducts.concat(data.products);
    if (data.products.length < 250) break;
  }
  return allProducts;
}

async function run() {
  const rawProducts = await fetchAllProducts();

  const cleaned = rawProducts
    // 1. Quitar productos marcados como (oculto)
    .filter(p => p.title && !/\(oculto\)/i.test(p.title))
    .map(p => {
      // 2. Dejar solo variantes disponibles y SIN precios ni datos del proveedor
      const availableVariants = (p.variants || [])
        .filter(v => v.available === true)
        .map(v => ({
          label: v.title === 'Default Title' ? 'Única' : v.title,
          talla: v.option1 || 'Única',
          color: v.option2 || null
        }));

      const images = (p.images || []).map(img => img.src).filter(Boolean);
      const rawCategory = (p.product_type || 'Otros').replace(/^\d+\s*-\s*/, '').trim();

      return {
        id: p.id,
        title: p.title.replace(/losmejoresuniformesb\.com/gi, '').trim(),
        category: rawCategory || 'Otros',
        images,
        variants: availableVariants
      };
    })
    // 3. Mostrar solo productos que tengan stock y al menos una foto
    .filter(p => p.variants.length > 0 && p.images.length > 0);

  // Evitar commits vacíos si el catálogo no cambió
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
  console.log(`Catálogo actualizado: ${cleaned.length} productos disponibles.`);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
