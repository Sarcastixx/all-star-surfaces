function vendorName(host) {
  const known = {
    "flooranddecor.com": "Floor & Decor",
    "daltile.com": "Daltile",
    "msisurfaces.com": "MSI",
    "bedrosians.com": "Bedrosians",
    "floridatile.com": "Florida Tile",
    "emser.com": "Emser",
    "arizonatile.com": "Arizona Tile",
    "shawfloors.com": "Shaw",
    "mohawkflooring.com": "Mohawk",
    "mannington.com": "Mannington",
    "pentalquartz.com": "Pental",
    "forbo.com": "Forbo",
    "thedixiegroup.com": "Dixie Group",
    "maslandcarpets.com": "Masland",
  };
  return known[host] || host.replace(/\.(com|net|org)$/, "");
}

function decodeEntities(value) {
  let text = String(value || "");
  for (let i = 0; i < 2; i++) {
    text = text
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;|&#x27;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");
  }
  return text;
}

function cleanUrl(src) {
  let url = decodeEntities(decodeEntities(String(src || "").trim()));
  url = url.replace(/\\u0026/g, "&").replace(/\\\//g, "/");
  if (url.startsWith("//")) url = "https:" + url;
  url = url.split(/\s/)[0].split("#")[0];
  if (!/^https:\/\//i.test(url)) return "";
  if (/\.(svg|gif)(\?|$)/i.test(url)) return "";
  if (/favicon|logo|sprite|icon-|placeholder|badge|payment|secured-by|avatar|pixel/i.test(url)) return "";
  return url;
}

function imageKey(url) {
  let name = url.split("?")[0].split("/").pop();
  try { name = decodeURIComponent(name); } catch { /* keep raw */ }
  return name.replace(/\.(jpe?g|png|webp)$/i, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function pushImage(list, src) {
  const url = cleanUrl(src);
  if (!url) return;
  const key = imageKey(url);
  const prev = list.findIndex((item) => imageKey(item) === key);
  if (prev >= 0) {
    const old = list[prev];
    const better = (old.includes("?") && !url.includes("?")) || (/\.webp(\?|$)/i.test(old) && /\.jpe?g(\?|$)/i.test(url));
    if (better) list[prev] = url;
    return;
  }
  list.push(url);
}

function collectJsonImages(value, out) {
  if (!value) return;
  if (typeof value === "string") pushImage(out, value);
  else if (Array.isArray(value)) value.forEach((item) => collectJsonImages(item, out));
  else if (typeof value === "object") collectJsonImages(value.url || value.contentUrl, out);
}

function readJsonLd(html) {
  let product = null;
  const blocks = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) || [];
  for (const block of blocks) {
    const raw = block.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "");
    try {
      const data = JSON.parse(raw);
      const list = [];
      const walk = (node) => {
        if (!node) return;
        if (Array.isArray(node)) node.forEach(walk);
        else if (typeof node === "object") {
          list.push(node);
          if (node["@graph"]) walk(node["@graph"]);
        }
      };
      walk(data);
      const found = list.find((entry) => {
        const type = entry["@type"];
        return type === "Product" || (Array.isArray(type) && type.includes("Product"));
      });
      if (found) product = found;
    } catch {
      /* ignore broken blocks */
    }
  }
  return product;
}

function optionLabel(html, name, value) {
  const safe = String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const field = String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("name=[\"']" + field + "[\"'][\\s\\S]{0,5000}?<option[^>]*value=[\"']" + safe + "[\"'][^>]*>([^<]+)", "i");
  const found = html.match(re);
  const text = found ? decodeEntities(found[1]) : String(value || "").replace(/-/g, " ");
  return text.replace(/\s+/g, " ").replace(/"/g, '"').trim();
}

function wooVariation(html, pageUrl) {
  const raw = html.match(/data-product_variations="([^"]+)"/);
  if (!raw) return null;
  let list;
  try { list = JSON.parse(decodeEntities(raw[1])); } catch { return null; }
  if (!Array.isArray(list) || !list.length) return null;
  const query = new URL(pageUrl).searchParams;
  const picked = list.find((item) => {
    const attrs = item.attributes || {};
    return Object.keys(attrs).every((key) => !query.get(key) || query.get(key) === String(attrs[key]));
  }) || null;
  return { list, picked };
}

function readProduct(html, pageUrl, host) {
  const product = readJsonLd(html);
  const facts = [];
  const want = ["Size", "Finish", "Material", "Color", "Brand", "Installation Options", "Coverage (sqft/pc)", "Product Thickness", "Shower Surface", "Placement Location", "Look", "Edge"];
  const spec = /b-pdp_specifications-name">\s*([^<]+?)\s*<\/span>[\s\S]{0,500}?b-pdp_specifications-number">\s*([^<]+?)\s*<\/span>/g;
  let match;
  while ((match = spec.exec(html))) {
    const name = match[1].replace(/\s+/g, " ").trim();
    const value = match[2].replace(/\s+/g, " ").trim();
    const line = name + ": " + value;
    if (want.includes(name) && value && !facts.includes(line)) facts.push(line);
  }
  const images = [];
  if (product) collectJsonImages(product.image, images);
  const woo = wooVariation(html, pageUrl);
  const picked = woo && woo.picked;
  const colors = new Set();
  if (woo) {
    woo.list.forEach((item) => {
      const color = item.attributes && item.attributes.attribute_pa_color;
      if (color) colors.add(String(color).toLowerCase());
    });
  }
  const chosen = [];
  if (picked && picked.image) {
    pushImage(chosen, picked.image.full_src || picked.image.src || picked.image.url);
  }
  const slug = new URL(pageUrl).pathname.split("/").filter(Boolean).pop() || "";
  const colorSlug = picked && picked.attributes && picked.attributes.attribute_pa_color;
  const harvested = [];
  const imgRe = /(?:src|data-src|data-large_image|data-zoom-image|content)=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)/gi;
  while ((match = imgRe.exec(html))) pushImage(harvested, match[1]);
  const loose = /https?:\\?\/\\?\/[^"'\\\s>]+\.(?:jpe?g|png|webp)/gi;
  while ((match = loose.exec(html))) pushImage(harvested, match[0]);
  harvested.forEach((src) => {
    const key = imageKey(src);
    const hasColor = colorSlug && key.includes(String(colorSlug).toLowerCase());
    const otherColor = [...colors].some((color) => color !== String(colorSlug || "").toLowerCase() && key.includes(color));
    const hasProduct = slug && key.includes(slug.toLowerCase());
    if (hasColor || (hasProduct && !otherColor)) pushImage(chosen, src);
  });
  const photos = [];
  (chosen.length ? chosen : images.concat(harvested)).forEach((src) => pushImage(photos, src));
  if (!photos.length) pushImage(photos, metaContent(html, "og:image"));
  const brand = product && product.brand && (product.brand.name || product.brand);
  const add = (label, value) => {
    if (!value) return;
    const line = label + ": " + String(value).replace(/\s+/g, " ").trim();
    if (!facts.some((fact) => fact.toLowerCase().startsWith(label.toLowerCase() + ":"))) facts.unshift(line);
  };
  if (picked && picked.attributes) {
    Object.keys(picked.attributes).forEach((key) => {
      const value = picked.attributes[key];
      if (!value) return;
      const label = key === "attribute_pa_color" ? "Color" : key === "attribute_pa_size" ? "Size" : key === "attribute_pa_finishes" || key === "attribute_pa_finish" ? "Finish" : key.replace(/^attribute_(pa_)?/, "").replace(/[_-]/g, " ");
      add(label.charAt(0).toUpperCase() + label.slice(1), optionLabel(html, key, value));
    });
    if (picked.display_price) add("Price", "$" + picked.display_price);
  }
  if (product) {
    add("Color", product.color);
    add("Material", product.material);
    add("Size", product.size);
    add("Brand", typeof brand === "string" ? brand : "");
    const price = product.offers && (product.offers.price || (Array.isArray(product.offers) && product.offers[0] && product.offers[0].price));
    if (price) facts.unshift("Price: $" + price + (html.includes("/ piece") ? " / piece" : ""));
  }
  let title = (product && product.name) || metaContent(html, "og:title") || "";
  title = decodeEntities(String(title)).replace(/\s+/g, " ").trim();
  title = title.replace(/\s+[|\-–—]\s+.*$/, "");
  if (colorSlug) {
    const color = optionLabel(html, "attribute_pa_color", colorSlug);
    if (color && title.toLowerCase().indexOf(color.toLowerCase()) < 0) title = (title + " " + color).trim();
  }
  const detail = String((picked && picked.variation_description) || (product && product.description) || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 320);
  return {
    title: title.slice(0, 120),
    vendor: vendorName(host),
    photo: photos[0] || "",
    photos: photos.slice(0, 8),
    facts: facts.slice(0, 12),
    detail,
    link: pageUrl,
  };
}

function metaContent(html, prop) {
  const one = new RegExp("<meta[^>]+(?:property|name)=[\"']" + prop + "[\"'][^>]+content=[\"']([^\"']+)[\"']", "i");
  const two = new RegExp("<meta[^>]+content=[\"']([^\"']+)[\"'][^>]+(?:property|name)=[\"']" + prop + "[\"']", "i");
  const found = html.match(one) || html.match(two);
  return found ? found[1] : "";
}

const FULL_PIN = "1976@llstar!";
const UPDATE_PIN = "Allstar.update!";

function normPin(pin) {
  return String(pin || "").trim().replace(/\s+/g, "");
}

function roleFromPin(pin) {
  const p = normPin(pin);
  if (p === FULL_PIN) return "full";
  if (p.toLowerCase() === UPDATE_PIN.toLowerCase()) return "update";
  return null;
}

function pinForRole(role) {
  return role === "update" ? UPDATE_PIN : FULL_PIN;
}

async function tokenFor(pin) {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("all-star-studio:" + String(pin || "").trim()),
  );
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function roleFromToken(token) {
  if (!token) return null;
  if (token === (await tokenFor(FULL_PIN))) return "full";
  if (token === (await tokenFor(UPDATE_PIN))) return "update";
  return null;
}

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export class CatalogDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  sql() {
    const sql = this.ctx.storage.sql;
    sql.exec("create table if not exists catalog (id integer primary key, body text)");
    sql.exec("create table if not exists boards (id text primary key, body text)");
    return sql;
  }

  read() {
    const rows = this.sql().exec("select body from catalog where id = 1").toArray();
    if (!rows.length || !rows[0].body) return null;
    try {
      return JSON.parse(rows[0].body);
    } catch {
      return null;
    }
  }

  write(data) {
    this.sql().exec(
      "insert into catalog (id, body) values (1, ?) on conflict(id) do update set body = excluded.body",
      JSON.stringify(data),
    );
  }

  readBoard(id) {
    const rows = this.sql().exec("select body from boards where id = ?", id).toArray();
    if (!rows.length || !rows[0].body) return null;
    try {
      return JSON.parse(rows[0].body);
    } catch {
      return null;
    }
  }

  saveBoard(board) {
    this.sql().exec(
      "insert into boards (id, body) values (?, ?) on conflict(id) do update set body = excluded.body",
      board.id,
      JSON.stringify(board),
    );
  }

  listBoards() {
    const rows = this.sql().exec("select body from boards").toArray();
    const boards = [];
    for (const row of rows) {
      let board;
      try { board = JSON.parse(row.body); } catch { continue; }
      if (!board || !board.id) continue;
      const items = Array.isArray(board.items) ? board.items : [];
      const real = items.some((item) => String(item.photo || "").startsWith("https://") || String(item.photo || "").startsWith("/images/"));
      if (!real && !String(board.name || "").trim()) continue;
      const likes = board.likes && typeof board.likes === "object" ? board.likes : {};
      let liked = 0;
      Object.keys(likes).forEach((key) => {
        if (Array.isArray(likes[key]) && likes[key].length) liked += 1;
      });
      boards.push({
        id: String(board.id),
        name: String(board.name || "Untitled").slice(0, 80),
        count: items.length,
        liked,
      });
    }
    boards.sort((a, b) => a.name.localeCompare(b.name));
    return json({ boards });
  }

  boardWrite(path, body) {
    if (path === "/api/board/like") {
      const id = String(body.id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24);
      const key = String(body.key || "").slice(0, 80);
      const voter = String(body.voter || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 32);
      const board = this.readBoard(id);
      if (!board || !voter || !key) return json({ error: "Not found" }, 404);
      if (!board.likes || typeof board.likes !== "object") board.likes = {};
      const list = Array.isArray(board.likes[key]) ? board.likes[key] : [];
      const next = body.on === false ? list.filter((v) => v !== voter) : list.concat(list.indexOf(voter) >= 0 ? [] : [voter]);
      board.likes[key] = next.slice(0, 40);
      this.saveBoard(board);
      return json({ ok: true, count: board.likes[key].length });
    }
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 24).map((item, i) => ({
      key: String((item && item.key) || ("i" + i)).slice(0, 80),
      vendor: String((item && item.vendor) || "").slice(0, 80),
      title: String((item && item.title) || "").slice(0, 120),
      room: String((item && item.room) || "").slice(0, 80),
      photo: String((item && item.photo) || "").slice(0, 500000),
      photos: (Array.isArray(item && item.photos) ? item.photos : []).slice(0, 8).map((src) => String(src).slice(0, 1000)).filter((src) => src.startsWith("https://") || src.startsWith("/")),
      facts: (Array.isArray(item && item.facts) ? item.facts : []).slice(0, 12).map((line) => String(line).slice(0, 120)),
      detail: String((item && item.detail) || "").slice(0, 500),
      link: String((item && item.link) || "").slice(0, 400),
    })).filter((item) => item.photo);
    if (!items.length) return json({ error: "Add a photo first" }, 400);
    let id = String(body.id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24);
    const existing = id ? this.readBoard(id) : null;
    if (!id || !existing) id = "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const board = {
      id,
      name: String(body.name || "").slice(0, 80),
      note: String(body.note || "").slice(0, 400),
      items,
      likes: (existing && existing.likes) || {},
    };
    this.saveBoard(board);
    return json({ ok: true, id });
  }

  async product(raw) {
    let page;
    try {
      page = new URL(String(raw || "").trim());
    } catch {
      return json({ error: "Paste a full product link" }, 400);
    }
    if (page.protocol !== "https:") return json({ error: "Use an https link" }, 400);
    const host = page.hostname.replace(/^www\./, "");
    if (!host.includes(".") || /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(host)) {
      return json({ error: "That link is not allowed" }, 400);
    }
    let html = "";
    let status = 0;
    const agents = [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    ];
    for (const agent of agents) {
      try {
        const res = await fetch(page.toString(), {
          headers: {
            "user-agent": agent,
            accept: "text/html,application/xhtml+xml",
            "accept-language": "en-US,en;q=0.9",
            referer: "https://www.google.com/",
          },
          redirect: "follow",
        });
        status = res.status;
        if (!res.ok) continue;
        html = (await res.text()).slice(0, 1600000);
        break;
      } catch {
        status = 0;
      }
    }
    if (!html) return json({ error: "That page did not open" + (status ? " (" + status + ")" : "") }, 400);
    const parsed = readProduct(html, page.toString(), host);
    if (!parsed.title || !parsed.photo) return json({ error: "No tile photos on that page" }, 400);
    return json(parsed);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "GET" && path === "/api/catalog") {
      const stored = this.read() || { remnants: [], jobs: [], photos: {}, copy: {} };
      const copy = Object.assign({}, stored.copy || {});
      delete copy.sheetWebhook;
      return json({
        remnants: stored.remnants || [],
        jobs: stored.jobs || [],
        photos: stored.photos || {},
        copy: copy,
      });
    }
    if (request.method === "GET" && path === "/api/boards") {
      const role = await roleFromToken(request.headers.get("x-studio-token") || "");
      if (!role) return json({ error: "Staff sign-in required" }, 401);
      return this.listBoards();
    }
    if (request.method === "GET" && path === "/api/board") {
      const id = String(url.searchParams.get("id") || "").replace(/[^a-zA-Z0-9_-]/g, "");
      const rows = this.sql().exec("select body from boards where id = ?", id).toArray();
      if (!rows.length || !rows[0].body) return json({ error: "Not found" }, 404);
      try {
        return json(JSON.parse(rows[0].body));
      } catch {
        return json({ error: "Not found" }, 404);
      }
    }
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    let body = {};
    try {
      body = await request.json();
    } catch {
      return json({ error: "Bad request" }, 400);
    }
    if (path === "/api/login") {
      const role = roleFromPin(body.pin);
      if (!role) return json({ ok: false }, 401);
      return json({ ok: true, token: await tokenFor(pinForRole(role)), role });
    }
    if (path === "/api/quote") {
      const current = this.read() || { remnants: [], jobs: [], photos: {}, copy: {}, quotes: [] };
      if (!Array.isArray(current.quotes)) current.quotes = [];
      if (!current.copy) current.copy = {};
      const item = {
        at: new Date().toISOString(),
        name: String(body.name || "").trim(),
        phone: String(body.phone || "").trim(),
        email: String(body.email || "").trim(),
        projectType: String(body.projectType || "").trim(),
        rooms: String(body.rooms || "").trim(),
        timing: String(body.timing || "").trim(),
        sqft: String(body.sqft || "").trim(),
        notes: String(body.notes || "").trim(),
        remnant: String(body.remnant || "").trim(),
      };
      if (!item.name || !item.phone || !item.email) {
        return json({ error: "Name, phone, and email are required" }, 400);
      }
      current.quotes.unshift(item);
      current.quotes = current.quotes.slice(0, 200);
      this.write(current);
      const sheet =
        (this.env && this.env.SHEET_WEBHOOK) ||
        (current.copy && current.copy.sheetWebhook) ||
        "";
      if (sheet) {
        const job = fetch(sheet, {
          method: "POST",
          headers: { "content-type": "text/plain;charset=utf-8" },
          body: JSON.stringify(item),
          redirect: "follow",
        }).catch(() => null);
        if (this.ctx && this.ctx.waitUntil) this.ctx.waitUntil(job);
        else await job;
      }
      return json({ ok: true });
    }
    if (path === "/api/board/like") {
      return this.boardWrite(path, body);
    }
    if (path === "/api/board" || path === "/api/product") {
      const role = await roleFromToken(body.token);
      if (!role) return json({ error: "Staff sign-in required" }, 401);
      if (path === "/api/product") return this.product(body.url || "");
      return this.boardWrite(path, body);
    }
    const role = await roleFromToken(body.token);
    if (!role) return json({ error: "Studio login required" }, 401);
    if ((path === "/api/copy" || path === "/api/photo" || path === "/api/photo/delete") && role !== "full") {
      return json({ error: "Full edit login required" }, 403);
    }
    const current = this.read() || { remnants: [], jobs: [], photos: {} };
    if (!Array.isArray(current.remnants)) current.remnants = [];
    if (!Array.isArray(current.jobs)) current.jobs = [];
    if (!current.photos) current.photos = {};
    if (!current.copy) current.copy = {};
    if (!Array.isArray(current.quotes)) current.quotes = [];
    if (path === "/api/remnant") {
      const item = body.item || {};
      if (!item.title) return json({ error: "Add a title" }, 400);
      if (!item.id) item.id = "r-" + Date.now();
      const idx = current.remnants.findIndex((r) => r.id === item.id);
      if (idx >= 0) current.remnants[idx] = item;
      else current.remnants.unshift(item);
      this.write(current);
      return json({ ok: true, id: item.id });
    }
    if (path === "/api/remnant/delete") {
      current.remnants = current.remnants.filter((r) => r.id !== body.id);
      this.write(current);
      return json({ ok: true });
    }
    if (path === "/api/job") {
      const item = body.item || {};
      if (!item.caption || !item.photo) return json({ error: "Photo and caption are required" }, 400);
      if (!item.id) item.id = "j-" + Date.now();
      const idx = current.jobs.findIndex((r) => r.id === item.id);
      if (idx >= 0) current.jobs[idx] = item;
      else current.jobs.unshift(item);
      this.write(current);
      return json({ ok: true, id: item.id });
    }
    if (path === "/api/job/delete") {
      current.jobs = current.jobs.filter((r) => r.id !== body.id);
      this.write(current);
      return json({ ok: true });
    }
    if (path === "/api/photo") {
      if (!body.slot || !body.photo) return json({ error: "Add a photo" }, 400);
      current.photos[body.slot] = body.photo;
      this.write(current);
      return json({ ok: true });
    }
    if (path === "/api/photo/delete") {
      delete current.photos[body.slot];
      this.write(current);
      return json({ ok: true });
    }
    if (path === "/api/copy") {
      current.copy = Object.assign({}, current.copy || {}, body.copy || {});
      this.write(current);
      return json({ ok: true });
    }
    return json({ error: "Not found" }, 404);
  }
}

async function seedIfEmpty(env, request, stub) {
  const res = await stub.fetch(new Request("https://catalog/api/catalog"));
  const data = await res.json();
  const empty =
    (!data.remnants || !data.remnants.length) &&
    (!data.jobs || !data.jobs.length);
  if (!empty) return;
  const seedRes = await env.ASSETS.fetch(new URL("/data/catalog.json", request.url));
  if (!seedRes.ok) return;
  const seed = await seedRes.json();
  const token = await tokenFor(PIN);
  for (const item of seed.remnants || []) {
    await stub.fetch(
      new Request("https://catalog/api/remnant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, item }),
      }),
    );
  }
  for (const item of seed.jobs || []) {
    await stub.fetch(
      new Request("https://catalog/api/job", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, item }),
      }),
    );
  }
  for (const slot of Object.keys(seed.photos || {})) {
    await stub.fetch(
      new Request("https://catalog/api/photo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, slot, photo: seed.photos[slot] }),
      }),
    );
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (!env.CATALOG) return json({ error: "Catalog is not bound yet" }, 503);
      const stub = env.CATALOG.get(env.CATALOG.idFromName("main"));
      if (request.method === "GET" && url.pathname === "/api/catalog") {
        await seedIfEmpty(env, request, stub);
      }
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
