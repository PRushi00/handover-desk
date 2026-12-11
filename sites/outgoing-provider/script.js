// The provider's page: shows the runbook evidence and the open requests, and lets the
// provider's operator publish a corrected runbook. Page data comes from the site's own API.

const API = new URL("./api/", import.meta.url);

export class App {
  static page = {
    /**
     * Read the runbook a request refers to, or version 1 with no reference.
     *
     * :param reference: A request reference, or undefined.
     * :return: The runbook data as JSON.
     */
    async getRunbook(reference) {
      const url = new URL("runbook", API);
      if (reference) {
        url.searchParams.set("reference", reference);
      }
      const response = await fetch(url);
      return response.json();
    },

    async listRequests() {
      const response = await fetch(new URL("requests", API));
      return (await response.json()).requests;
    },

    /**
     * The operator publishes runbook version 2 for one request. Same-origin only.
     *
     * :param reference: The request's reference.
     * :return: The API's answer.
     */
    async publish(reference) {
      const response = await fetch(new URL("publish", API), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference }),
      });
      return response.json();
    },
  };
}

function text(tag, value, className = "") {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) {
    node.className = className;
  }
  return node;
}

async function render() {
  const runbook = await App.page.getRunbook();
  const view = document.querySelector("#runbook");
  view.replaceChildren(
    text("p", runbook.label, "demo-label"),
    text("h3", `Version ${runbook.version}, published ${runbook.publishedOn}`),
    ...runbook.items.map((item) => {
      const card = document.createElement("article");
      card.append(
        text("h4", item.title),
        text("p", `Owner: ${item.owner}`),
        text("p", `Last tested: ${item.lastTestedOn}`),
        text("blockquote", item.quote),
      );
      return card;
    }),
  );

  const requests = await App.page.listRequests();
  const list = document.querySelector("#requests");
  list.replaceChildren();
  if (requests.length === 0) {
    list.append(text("p", "No corrective requests from clients yet."));
  }
  for (const request of requests) {
    const row = document.createElement("div");
    row.className = "request";
    row.append(text("span", `${request.reference}: ${request.itemId}, ${request.status}. Note: ${request.note}`));
    if (request.status === "open") {
      const button = text("button", `Publish runbook v2 for ${request.reference}`);
      button.type = "button";
      button.addEventListener("click", async () => {
        // The operator's own decision: a human confirm on this site before anything is published.
        if (!globalThis.confirm(`Publish runbook R-07 version 2 for ${request.reference}? It is signed by this provider and the client can read it. This cannot be undone.`)) {
          document.querySelector("#publish-status").textContent = `Not published: ${request.reference} is still open.`;
          return;
        }
        const result = await App.page.publish(request.reference);
        document.querySelector("#publish-status").textContent = result.ok
          ? `Published version 2 for ${request.reference}.`
          : `Publish refused: ${result.reason}`;
        await render();
      });
      row.append(button);
    }
    list.append(row);
  }
}

render().catch((error) => {
  document.querySelector("#runbook").textContent = `Could not load the runbook: ${error.message}`;
});
