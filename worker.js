const LIBRARY_ID = "your-library-ID";
const SCIX_BASE_URL = "https://api.scixplorer.org/v1";
const PAGE_SIZE = 200;

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    const cached = await env.CITATION_CACHE.get("metrics", { type: "json" });

    if (cached) {
      return jsonResponse(cached);
    }

    try {
      const result = await refreshMetrics(env);
      return jsonResponse(result);
    } catch (err) {
      return jsonResponse({ error: err.message }, 500);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(refreshMetrics(env));
  },
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

async function fetchAllBibcodes(token) {
  let all = [];
  let start = 0;

  while (true) {
    const url = `${SCIX_BASE_URL}/biblib/libraries/${LIBRARY_ID}?start=${start}&rows=${PAGE_SIZE}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Library fetch failed: ${res.status} - ${txt}`);
    }

    const data = await res.json();
    const docs = data?.documents || [];
    const numDocs = data?.metadata?.num_documents || docs.length;
    all.push(...docs);

    if (all.length >= numDocs || docs.length === 0) break;
    start += PAGE_SIZE;
  }

  return all;
}

async function fetchCitationCounts(token, bibcodes) {
  const body = ["bibcode", ...bibcodes].join("\n");

  const res = await fetch(
    `${SCIX_BASE_URL}/search/bigquery?q=*:*&fl=citation_count&rows=${bibcodes.length}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "big-query/csv",
      },
      body,
    }
  );

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Bigquery failed: ${res.status} - ${txt}`);
  }

  const data = await res.json();
  const docs = data?.response?.docs || [];
  return docs.map((d) => d.citation_count ?? 0);
}

async function refreshMetrics(env) {
  // SCIX_TOKEN is preferred; ADS_TOKEN still accepted so existing secrets keep working.
  const token = env.SCIX_TOKEN || env.ADS_TOKEN;
  if (!token) throw new Error("SCIX_TOKEN missing from environment");

  const bibcodes = await fetchAllBibcodes(token);

  if (bibcodes.length === 0) {
    const result = {
      papers: 0,
      citations: 0,
      h_index: 0,
      updated_at: new Date().toISOString(),
    };
    await env.CITATION_CACHE.put("metrics", JSON.stringify(result));
    return result;
  }

  const citationCounts = await fetchCitationCounts(token, bibcodes);

  const totalCitations = citationCounts.reduce((a, b) => a + b, 0);

  citationCounts.sort((a, b) => b - a);
  let hIndex = 0;
  for (let i = 0; i < citationCounts.length; i++) {
    if (citationCounts[i] >= i + 1) hIndex = i + 1;
    else break;
  }

  const result = {
    papers: bibcodes.length,
    citations: totalCitations,
    h_index: hIndex,
    updated_at: new Date().toISOString(),
  };

  await env.CITATION_CACHE.put("metrics", JSON.stringify(result));
  return result;
}
