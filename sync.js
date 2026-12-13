const fs = require('fs');

const STORE_URL = 'https://losmejoresuniformesb.com';
const MOSTRAR_AGOTADOS = true;

const sleep = ms => new Promise(r => setTimeout(r, ms));

const normalize = str =>
  (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

async function fetchJson(url, attempt = 1) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });

  if (res.status === 429 && attempt <= 4) {
    await sleep(2000 * attempt);
    return fetchJson(url, attempt + 1);
  }
  if (res.status === 400 || res.status === 404) return null;
  if (!res.ok) throw new Error(`Error HTTP ${res.status} en ${url}`);
  return res.json();
}

async function fetchAllProducts() {
  const byId = new Map();
  for (let page = 1; page <= 100; page++) {
    const data = await fetchJson(`${STORE_URL}/products.json?limit=250&page=${page}`);
    const products = data?.products || [];
    console.log(`Productos página ${page}: ${products.length}`);
    if (products.length === 0) break;

    let added = 0;
    for (const p of products) {
      if (!byId.has(p.id)) {
        byId.set(p.id, p);
        added++;
      }
    }
    if (added === 0) break;
    await sleep(350);
  }
  return Array.from(byId.values());
}

async function fetchOriginalCollections() {
  const productCollections = new Map();
  try {
    const data = await fetchJson(`${STORE_URL}/collections.json?limit=250`);
    const collections = (data?.collections || [])
      .filter(c => {
        const h = normalize(c.handle);
        const t = normalize(c.title);
        if (!c.handle || !c.title) return false;
        if (['all', 'frontpage', 'home-page'].includes(h)) return false;
        if (/oculto|losmejoresuniformesb/i.test(t) || /oculto/i.test(h)) return false;
        return (c.products_count ?? 1) > 0;
      })
      .sort((a, b) => (b.products_count || 0) - (a.products_count || 0))
      .slice(0, 35);

    console.log(`Colecciones originales encontradas: ${collections.length}`);

    for (const col of collections) {
      const cleanTitle = col.title
        .replace(/^\d+\s*[-–.]\s*/, '')
        .replace(/losmejoresuniformesb\.com/gi, '')
        .trim();
      if (!cleanTitle) continue;

      for (let page = 1; page <= 10; page++) {
        const colData = await fetchJson(
          `${STORE_URL}/collections/${col.handle}/products.json?limit=250&page=${page}`
        );
        const items = colData?.products || [];
        if (items.length === 0) break;

        for (const item of items) {
          if (!productCollections.has(item.id)) {
            productCollections.set(item.id, new Set());
          }
          productCollections.get(item.id).add(cleanTitle);
        }

        if (items.length < 250) break;
        await sleep(250);
      }
      await sleep(200);
    }
  } catch (err) {
    console.log('Aviso: no se pudieron leer colecciones originales, se usarán categorías inteligentes.', err.message);
  }
  return productCollections;
}

const CATEGORY_RULES = [
  { name: 'Uniformes', regex: /\b(uniformes?|conjuntos?|kits?|equipacion|equipaciones|trajes?)\b/ },
  { name: 'Camisetas', regex: /\b(camisetas?|camisas?|jerseys?|polos?|esqueletos?|musculosas?|tops?|visitante|local|tercera|seleccion|clubes?)\b/ },
  { name: 'Chaquetas y Buzos', regex: /\b(chaquetas?|chompas?|rompevientos?|cortavientos?|buzos?|sudaderas?|hoodies?|abrigos?|pantalones?|joggers?)\b/ },
  { name: 'Pantalonetas', regex: /\b(pantalonetas?|shorts?|bermudas?|licras?|lycras?)\b/ },
  { name: 'Balones', regex: /\b(balones?|balon|pelotas?|futsal|microfutbol|voleibol|baloncesto|basquet)\b/ },
  { name: 'Guayos y Calzado', regex: /\b(guayos?|zapatillas?|tenis|calzado|botines?|chimpunes?|taches?|torretines?)\b/ },
  { name: 'Guantes y Arquero', regex: /\b(guantes?|arqueros?|porteros?)\b/ },
  { name: 'Medias y Protección', regex: /\b(medias?|calcetines?|canilleras?|espinilleras?|rodilleras?|tobilleras?|coderas?|vendajes?|mangas?)\b/ },
  { name: 'Accesorios', regex: /\b(gorras?|maletas?|morrales?|tulas?|bolsos?|bandas?|capitan|silbatos?|pitos?|conos?|petos?|infladores?|bombas?|termos?|botilitos?|cuerdas?|lazos?|escaleras?|mallas?|redes?|llaveros?|relojes?|accesorios?)\b/ }
];

const COLOR_MAP = [
  ['Negro', /\bnegro|negra|black\b/],
  ['Blanco', /\bblanco|blanca|white\b/],
  ['Azul', /\bazul|blue|navy|marino\b/],
  ['Celeste', /\bceleste|cielo|turquesa\b/],
  ['Rojo', /\brojo|roja|red\b/],
  ['Verde', /\bverde|green|lima\b/],
  ['Amarillo', /\bamarillo|amarilla|yellow\b/],
  ['Gris', /\bgris|gray|grey|plata\b/],
  ['Rosado', /\brosado|rosada|rosa|pink\b/],
  ['Morado', /\bmorado|morada|lila|violeta|purple\b/],
  ['Naranja', /\bnaranja|anaranjado|orange\b/],
  ['Vinotinto', /\bvinotinto|granate|burgundy\b/],
  ['Dorado', /\bdorado|dorada|oro|gold\b/],
  ['Beige', /\bbeige|crema|arena\b/]
];

function classifyProduct(p, variants) {
  const tags = Array.isArray(p.tags) ? p.tags : String(p.tags || '').split(',');
  const cleanTags = tags
    .map(t => String(t).trim())
    .filter(t => t && !/losmejoresuniformesb|^\d+$/i.test(t));

  const titleNorm = normalize(p.title);
  const typeNorm = normalize(p.product_type);
  const fullText = `${titleNorm} ${typeNorm} ${normalize(cleanTags.join(' '))}`;

  const categories = new Set();
  for (const rule of CATEGORY_RULES) {
    if (rule.regex.test(titleNorm) || rule.regex.test(typeNorm)) {
      categories.add(rule.name);
    }
  }
  // Si no coincidió por título/tipo, probar también con etiquetas
  if (categories.size === 0) {
    for (const rule of CATEGORY_RULES) {
      if (rule.regex.test(fullText)) {
        categories.add(rule.name);
      }
    }
  }
  if (categories.size === 0) {
    const rawCat = (p.product_type || '')
      .replace(/^\d+\s*[-–.]\s*/, '')
      .replace(/producto terminado/i, 'Otros')
      .trim();
    categories.add(rawCat || 'Otros');
  }

  // Líneas / Público
  const lineas = new Set();
  if (/\b(player|version jugador|jugador|authentic|autentic|match)\b/.test(fullText)) {
    lineas.add('Versión Jugador');
  }
  if (/\b(retro|vintage|clasic[oa])\b/.test(fullText)) {
    lineas.add('Retro');
  }
  const hasKidSize = variants.some(v => /^(4|6|8|10|12|14|16|2t|3t|4t|nino|niño|infantil)$/i.test(normalize(v.talla)));
  if (/\b(nino|ninos|infantil|kids|junior|juvenil)\b/.test(fullText) || hasKidSize) {
    lineas.add('Niño / Infantil');
  }
  if (/\b(dama|mujer|femenin[oa]|woman|women)\b/.test(fullText)) {
    lineas.add('Dama / Mujer');
  }

  // Colores
  const colors = new Set();
  const colorSource = `${fullText} ${normalize(variants.map(v => `${v.color || ''} ${v.label || ''}`).join(' '))}`;
  for (const [colorName, regex] of COLOR_MAP) {
    if (regex.test(colorSource)) colors.add(colorName);
  }

  return {
    categories: Array.from(categories),
    lineas: Array.from(lineas),
    colors: Array.from(colors),
    searchTags: cleanTags.slice(0, 15).join(' ')
  };
}

async function run() {
  const [rawProducts, productCollections] = await Promise.all([
    fetchAllProducts(),
    fetchOriginalCollections()
  ]);

  let ocultos = 0;
  let sinFoto = 0;
  let agotadosOmitidos = 0;
  const cleaned = [];
  const activeCollections = new Set();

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
        talla: v.option1 === 'Default Title' ? 'Única' : (v.option1 || 'Única'),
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

    const info = classifyProduct(p, finalVariants);
    const cols = Array.from(productCollections.get(p.id) || []);
    cols.forEach(c => activeCollections.add(c));

    cleaned.push({
      id: p.id,
      title: p.title.replace(/losmejoresuniformesb\.com/gi, '').trim(),
      category: info.categories[0],
      categories: info.categories,
      collections: cols,
      lineas: info.lineas,
      colors: info.colors,
      tags: info.searchTags,
      created_at: p.created_at || p.published_at || '',
      images,
      variants: finalVariants
    });
  }

  console.log(
    `Resumen -> Descargados: ${rawProducts.length} | Ocultos: ${ocultos} | Sin foto: ${sinFoto} | Agotados omitidos: ${agotadosOmitidos} | Publicados: ${cleaned.length} | Colecciones: ${activeCollections.size}`
  );

  const output = {
    updated_at: new Date().toISOString(),
    total: cleaned.length,
    collections: Array.from(activeCollections).sort((a, b) => a.localeCompare(b, 'es')),
    products: cleaned
  };

  let previous = '';
  if (fs.existsSync('catalogo.json')) {
    try {
      const prevObj = JSON.parse(fs.readFileSync('catalogo.json', 'utf8'));
      previous = JSON.stringify({ collections: prevObj.collections, products: prevObj.products });
    } catch {}
  }

  if (previous === JSON.stringify({ collections: output.collections, products: output.products })) {
    console.log('Sin cambios en el catálogo.');
    return;
  }

  fs.writeFileSync('catalogo.json', JSON.stringify(output, null, 2), 'utf8');
  console.log(`Catálogo actualizado: ${cleaned.length} productos publicados.`);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
