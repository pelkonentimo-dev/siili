export default {
  async scheduled(event, env, ctx) {
    await tallennaSaa(env);
    await tallennaKuva(env);
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "application/json"
    };
         if (url.pathname === "/favicon.png") {
      const gh = ["raw", "githubusercontent", "com"].join(".");
      const polku = ["pelkonentimo-dev", "siili", "main", "favicon.png"].join("/");
      const img = await fetch("https://" + gh + "/" + polku);
      return new Response(img.body, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" } });
    }

    if (url.pathname.startsWith("/owm/")) {
      const owmHost = ["tile", "openweathermap", "org"].join(".");
      const tilePath = url.pathname.replace("/owm/", "");
      const res = await fetch(`https://${owmHost}/map/${tilePath}?appid=${env.OWM_KEY}`);
      return new Response(res.body, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=1800" } });
    }


    if (url.pathname === "/nyt") {
      const host = ["api", "weather", "com"].join(".");
      const polku = ["v2", "pws", "observations", "current"].join("/");
      const wUrl = `https://${host}/${polku}?stationId=ISIILI2&format=json&units=m&numericPrecision=decimal&apiKey=${env.WEATHER_API_KEY}`;
      const res = await fetch(wUrl);
      return new Response(await res.text(), { headers: cors });
    }

     if (url.pathname === "/historia24") {
      const d0 = url.searchParams.get("d0") || "";
      const host = ["api", "weather", "com"].join(".");
      const [r0, r1] = await Promise.all([
        fetch(`https://${host}/v2/pws/history/all?stationId=ISIILI2&format=json&units=m&numericPrecision=decimal&date=${d0}&apiKey=${env.WEATHER_API_KEY}`).then(r => r.json()).catch(() => ({})),
        fetch(`https://${host}/v2/pws/observations/all/1day?stationId=ISIILI2&format=json&units=m&numericPrecision=decimal&apiKey=${env.WEATHER_API_KEY}`).then(r => r.json()).catch(() => ({}))
      ]);
      return new Response(JSON.stringify({ j0: r0, j1: r1 }), { headers: cors });
    }

    if (url.pathname === "/livekuva") {
      const u = await haeEcowittUrl(env);
      return new Response(JSON.stringify({ url: u }), { headers: cors });
    }

    if (url.pathname === "/tilastot") {
      const nyt = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Helsinki" });
      const q = (ehto, param) => {
        const sql = `SELECT MIN(temp) t0, MAX(temp) t1, MIN(dewpt) d0, MAX(dewpt) d1, MIN(hum) h0, MAX(hum) h1, MIN(vpd) v0, MAX(vpd) v1, MAX(wind) w1, MAX(gust) g1, MIN(pres) p0, MAX(pres) p1, MAX(rain) r1, MAX(sol) s1 FROM saa ${ehto}`;
        const stmt = env.DB.prepare(sql);
        return param ? stmt.bind(param).first() : stmt.first();
      };
      const [kk, vv, kaikki] = await Promise.all([
        q("WHERE aika LIKE ?", `${nyt.slice(0, 7)}%`),
        q("WHERE aika LIKE ?", `${nyt.slice(0, 4)}%`),
        q("")
      ]);
      return new Response(JSON.stringify({ kk, vv, kaikki }), { headers: cors });
    }

    if (url.pathname === "/laskuri") {
      await env.DB.prepare(
        "INSERT INTO laskuri (id, maara) VALUES (1, 1) ON CONFLICT(id) DO UPDATE SET maara = maara + 1"
      ).run();
      const r = await env.DB.prepare("SELECT maara FROM laskuri WHERE id = 1").first();
      return new Response(JSON.stringify({ maara: r?.maara ?? 1 }), { headers: cors });
    }

    if (url.pathname === "/tallenna") {
      try {
        const [saaTulos, kuvaTulos] = await Promise.all([
          tallennaSaa(env),
          tallennaKuva(env)
        ]);
        return new Response(JSON.stringify({ saa: saaTulos, kuva: kuvaTulos }), { headers: cors });
      } catch (err) {
        return new Response(JSON.stringify({ ok: false, virhe: err.message }), { headers: cors });
      }
    }

    if (url.pathname === "/kuvat") {
      if (!env.KUVAT) return new Response(JSON.stringify([]), { headers: cors });
      const pvm = url.searchParams.get("pvm") || new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Helsinki" });
      const list = await env.KUVAT.list({ prefix: `${pvm}/` });
      const tiedostot = list.objects.map(o => ({
        avain: o.key,
        aika: o.key.split("/")[1]?.replace(".jpg", "").replace("-", ":") || ""
      }));
      return new Response(JSON.stringify(tiedostot), { headers: cors });
    }

    if (url.pathname.startsWith("/kuva/")) {
      if (!env.KUVAT) return new Response("Ei varastoa", { status: 404 });
      const avain = decodeURIComponent(url.pathname.slice(6));
      const obj = await env.KUVAT.get(avain);
      if (!obj) return new Response("Kuvaa ei löydy", { status: 404 });
      return new Response(obj.body, {
        headers: {
          "Content-Type": "image/jpeg",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "public, max-age=86400"
        }
      });
    }

    if (url.pathname === "/tutka") {
      const cache = caches.default;
      const cached = await cache.match(request);
      if (cached) return cached;

      const fmiHost = ["openwms", "fmi", "fi"].join(".");
      const fmiUrl = new URL(`https://${fmiHost}/geoserver/wms`);
      url.searchParams.forEach((v, k) => fmiUrl.searchParams.set(k, v));

      const fmiRes = await fetch(fmiUrl.toString(), {
        headers: { "User-Agent": "SiilinjarviSaaasema/1.0" }
      });

      const body = await fmiRes.arrayBuffer();
      const resp = new Response(body, {
        status: fmiRes.status,
        headers: {
          "Content-Type": fmiRes.headers.get("Content-Type") || "image/png",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "public, max-age=3600"
        }
      });

      if (fmiRes.ok) await cache.put(request, resp.clone());
      return resp;
    }

    const paivat = parseInt(url.searchParams.get("paivat") || "7", 10);
    const alku = url.searchParams.get("alku");
    const loppu = url.searchParams.get("loppu");

    let stmt;
    if (alku && loppu) {
      stmt = env.DB.prepare("SELECT * FROM saa WHERE aika >= ? AND aika <= ? ORDER BY aika ASC")
        .bind(`${alku} 00:00:00`, `${loppu} 23:59:59`);
    } else {
      const rajaDate = new Date(Date.now() - paivat * 86400000);
      const raja = rajaDate.toLocaleString("sv-SE", { timeZone: "Europe/Helsinki" });
      stmt = env.DB.prepare("SELECT * FROM saa WHERE aika >= ? ORDER BY aika ASC").bind(raja);
    }

    const { results } = await stmt.all();
    return new Response(JSON.stringify(results), { headers: cors });
  }
};

async function tallennaSaa(env) {
  if (!env.DB) throw new Error("DB-tietokantaa ei ole kytketty");
  const host = ["api", "weather", "com"].join(".");
  const polku = ["v2", "pws", "observations", "current"].join("/");
  const wUrl = `https://${host}/${polku}?stationId=ISIILI2&format=json&units=m&numericPrecision=decimal&apiKey=${env.WEATHER_API_KEY}`;

  const res = await fetch(wUrl);
  const json = await res.json();
  if (!json?.observations?.length) return { ok: false, syy: "Ei dataa" };

  const o = json.observations[0];
  const m = o.metric;
  const svp = 0.61078 * Math.exp((17.27 * m.temp) / (m.temp + 237.3));
  const vpd = +(Math.max(0, svp * (1 - o.humidity / 100))).toFixed(2);
  const wind = +(m.windSpeed / 3.6).toFixed(1);
  const gust = +(m.windGust / 3.6).toFixed(1);

  await env.DB.prepare(
    "INSERT OR IGNORE INTO saa (aika, temp, dewpt, hum, vpd, wind, gust, wdir, pres, rain, sol) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    o.obsTimeLocal, m.temp, m.dewpt, o.humidity, vpd,
    wind, gust, o.winddir ?? 0, m.pressure, m.precipTotal, o.solarRadiation ?? 0
  ).run();

  return { ok: true, tallennettu: o.obsTimeLocal };
}

function etsiKuvaUrl(o) {
  if (!o) return null;
  if (typeof o === "string" && o.startsWith("http") && /\.(jpg|jpeg|png)/i.test(o)) return o;
  if (typeof o === "object") {
    for (const k in o) {
      const f = etsiKuvaUrl(o[k]);
      if (f) return f;
    }
  }
  return null;
}

async function haeEcowittUrl(env) {
  const ecoHost = ["api", "ecowitt", "net"].join(".");
  const listRes = await fetch(`https://${ecoHost}/api/v3/device/list?application_key=${env.ECOWITT_APP_KEY}&api_key=${env.ECOWITT_API_KEY}`);
  const listJson = await listRes.json();
  const devs = listJson?.data?.list || [];
  const hp = devs.find(x => String(x.type).includes("HP") || x.mac) || devs[0];

  let kuvaUrl = etsiKuvaUrl(listJson);
  if (hp?.mac) {
    const rtRes = await fetch(`https://${ecoHost}/api/v3/device/real_time?application_key=${env.ECOWITT_APP_KEY}&api_key=${env.ECOWITT_API_KEY}&mac=${encodeURIComponent(hp.mac)}&call_back=all`);
    const rtJson = await rtRes.json();
    kuvaUrl = etsiKuvaUrl(rtJson) || kuvaUrl;
  }
  return kuvaUrl;
}

async function tallennaKuva(env) {
  if (!env.KUVAT) return { ok: false, syy: "KUVAT-varastoa ei ole kytketty" };

  const omHost = ["api", "open-meteo", "com"].join(".");
  const omRes = await fetch(`https://${omHost}/v1/forecast?latitude=63.075&longitude=27.66&daily=sunrise,sunset&timeformat=unixtime&timezone=Europe%2FHelsinki&forecast_days=1`);
  const omJson = await omRes.json();
  if (omJson?.daily?.sunrise?.[0] && omJson?.daily?.sunset?.[0]) {
    const nyt = Date.now();
    const nousu = omJson.daily.sunrise[0] * 1000 - 3600000;
    const lasku = omJson.daily.sunset[0] * 1000 + 3600000;
    if (nyt < nousu || nyt > lasku) {
      return { ok: false, syy: "Yötila – kuvaa ei tallenneta" };
    }
  }

  const kuvaUrl = await haeEcowittUrl(env);
  if (!kuvaUrl) return { ok: false, syy: "Kameran kuvalinkkiä ei löytynyt" };

  const imgRes = await fetch(`${kuvaUrl}?t=${Date.now()}`);
  if (!imgRes.ok) return { ok: false, syy: "Kuvan lataus epäonnistui" };

  const aikaStr = new Date().toLocaleString("sv-SE", { timeZone: "Europe/Helsinki" });
  const pvm = aikaStr.slice(0, 10);
  const klo = aikaStr.slice(11, 16).replace(":", "-");
  const avain = `${pvm}/${klo}.jpg`;

  await env.KUVAT.put(avain, await imgRes.arrayBuffer(), {
    httpMetadata: { contentType: "image/jpeg" }
  });

  return { ok: true, tallennettu: avain };
}
