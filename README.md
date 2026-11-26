# SciX Citation Metrics Worker

A small [Cloudflare Worker](https://developers.cloudflare.com/workers/) that reads a
[SciX](https://scixplorer.org) (formerly NASA ADS) library and returns its citation metrics
as JSON:

```json
{
  "papers": 42,
  "citations": 1234,
  "h_index": 17,
  "updated_at": "2026-11-26T06:00:00.000Z"
}
```

Use it to show live publication stats on a personal website without putting your SciX API
token in the browser.

You can set up everything in this guide in a web browser, on the Cloudflare dashboard. You don't
need to install anything.

## How it works

1. A **cron trigger** runs the worker on a schedule (for example, once a day).
2. The worker gets every bibcode in your SciX library (`/biblib/libraries/{id}`).
3. It sends all the bibcodes in one `/search/bigquery` request to get each paper's
   `citation_count`.
4. It works out the paper count, the total citations and the h-index, then stores the result in
   **Workers KV** under the key `metrics`.
5. An HTTP `GET` to the worker returns the cached result. If the cache is empty, it computes
   the metrics on the spot.

The response includes CORS headers (`Access-Control-Allow-Origin: *`), so any web page can
call it.

## Repository layout

```
.
├── worker.js   # the worker code (paste this into the Cloudflare editor)
└── README.md
```

---

## Setup

### What you need

- A free [Cloudflare account](https://dash.cloudflare.com/sign-up)
- A [SciX account](https://scixplorer.org) with a library holding your papers. Your old ADS
  account and libraries carry over to SciX automatically.

### Step 1: Get your SciX API token

1. Sign in at <https://scixplorer.org>.
2. Go to **Settings → API Token**: <https://scixplorer.org/user/settings/token>.
3. Generate a token and copy it somewhere safe for now. You will paste it into Cloudflare in
   step 6.

> Keep the token private. Never paste it into `worker.js` or commit it to GitHub.

### Step 2: Find your library ID

1. In SciX, open **My Libraries** and click the library that contains your papers.
2. The library ID is the last part of the page URL, for example:
   ```
   https://scixplorer.org/user/libraries/4cGgGGFNRXy9xh-yCjWYMA
                                         └──────── library ID ─┘
   ```
3. Copy it. You will put it into the code in step 3.

> The token must belong to the library's owner, or to someone the library has been shared
> with. Otherwise the worker can't read the library.

### Step 3: Create the worker

1. Log in to the [Cloudflare dashboard](https://dash.cloudflare.com).
2. In the left sidebar, open **Compute (Workers) → Workers & Pages**.
3. Click **Create** (or **Create application**), then choose **Start with Hello World!**.
4. Give the worker a name, for example `scix-citations`. The name becomes part of its URL:
   `https://scix-citations.<your-subdomain>.workers.dev`.
5. Click **Deploy**. This deploys a placeholder "Hello World" worker.
6. Click **Edit code**. The online code editor opens.
7. Delete everything in the editor and paste in the full contents of
   [`worker.js`](worker.js).
8. Near the top of the code, replace the library ID with your own from step 2:
   ```js
   const LIBRARY_ID = "your-library-id-here";
   ```
9. Click **Deploy** (top right).

> Don't open the worker URL yet. It will return an error until you finish steps 4 to 6.

### Step 4: Create the KV namespace (the cache)

1. In the left sidebar, open **Storage & Databases → Workers KV**.
2. Click **Create** (or **Create instance**).
3. Enter the name `CITATION_CACHE` and click **Create**.

### Step 5: Connect the KV namespace to the worker

1. Go back to **Workers & Pages** and click your worker.
2. Open the **Bindings** tab and click **Add binding**.
3. Choose **KV namespace**.
4. Fill in:
   - **Variable name:** `CITATION_CACHE` (it must match exactly, since the code uses this name)
   - **KV namespace:** select `CITATION_CACHE` from the list
5. Click **Add binding** (or **Save**).

### Step 6: Add your SciX token as a secret

1. In your worker, open **Settings → Variables and Secrets**.
2. Click **Add**.
3. Fill in:
   - **Type:** `Secret`
   - **Variable name:** `SCIX_TOKEN`
   - **Value:** paste your SciX token from step 1
4. Click **Deploy** (or **Save**).

Secrets are encrypted. Once saved, nobody can view them again, including you, in the dashboard.

> For backwards compatibility, the worker also accepts a secret named `ADS_TOKEN`. If you're
> moving an old ADS worker, you can keep the existing secret and just replace the code.

### Step 7: Schedule automatic refreshes (cron trigger)

1. In your worker, open **Settings → Trigger Events** (in some dashboard versions this is
   **Triggers**).
2. Click **Add** and choose **Cron Triggers**.
3. Choose a schedule. For example, **Day of week** at a set hour, or enter a cron expression
   such as:
   ```
   0 6 * * *
   ```
   This runs once a day at 06:00 UTC. Daily is plenty, since citation counts change slowly and
   SciX applies API rate limits.
4. Click **Add**.

### Step 8: Test it

Open your worker URL in a browser:

```
https://scix-citations.<your-subdomain>.workers.dev
```

You'll find the exact URL on the worker's overview page, under **Domains & Routes**.

You should see JSON with `papers`, `citations`, `h_index` and `updated_at`. The first request
fills the cache, so it may take a few seconds. Later requests are instant.

---

## Using it on your website

```html
<p>
  Papers: <span id="papers">–</span> ·
  Citations: <span id="citations">–</span> ·
  h-index: <span id="h-index">–</span>
</p>

<script>
  fetch("https://scix-citations.<your-subdomain>.workers.dev")
    .then((r) => r.json())
    .then((m) => {
      document.getElementById("papers").textContent = m.papers;
      document.getElementById("citations").textContent = m.citations;
      document.getElementById("h-index").textContent = m.h_index;
    });
</script>
```

---

## Maintenance (all in the dashboard)

### Force a refresh now

The cached result is only updated by the cron trigger. To refresh it right away:

1. Go to **Storage & Databases → Workers KV** and click `CITATION_CACHE`.
2. Open the **KV Pairs** tab.
3. Find the key `metrics` and delete it.
4. Open your worker URL in the browser. The worker sees the empty cache and recomputes the
   metrics.

### Update the code

1. Open your worker and click **Edit code**.
2. Paste in the new code, then click **Deploy**.
3. If the numbers should change straight away, also [force a refresh](#force-a-refresh-now).

### Change or rotate the token

1. Generate a new token on the [SciX token page](https://scixplorer.org/user/settings/token).
2. In your worker, open **Settings → Variables and Secrets**.
3. Edit `SCIX_TOKEN`, paste the new value and click **Deploy**.

### View logs and errors

Open your worker and go to the **Logs** tab (sometimes listed under **Observability**). You can
turn on Workers Logs there if they aren't enabled yet. You can also see past cron runs and whether
they succeeded on the trigger events page.

---

## Troubleshooting

| What you see | Likely cause |
|---|---|
| `{"error": "SCIX_TOKEN missing from environment"}` | The secret isn't set, or isn't named exactly `SCIX_TOKEN`. See step 6. |
| `Cannot read properties of undefined (reading 'get')` | The KV binding is missing, or its variable name isn't exactly `CITATION_CACHE`. See step 5. |
| `Library fetch failed: 401` | The token is wrong or expired. Generate a new one. |
| `Library fetch failed: 403` / `404` | `LIBRARY_ID` is wrong, or the token's account can't access that library. |
| `Bigquery failed: 429` | You hit the SciX API rate limit. Make the cron trigger run less often. |
| Old numbers after changing the code | The KV cache still holds the previous result. See [Force a refresh now](#force-a-refresh-now). |

## Credits

Data from the [SciX / NASA Astrophysics Data System](https://scixplorer.org) API
([API docs](https://github.com/adsabs/adsabs-dev-api)).
