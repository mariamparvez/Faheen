(() => {
  const $ = id => document.getElementById(id);
  const fields = ["audience-size", "sms-message", "sender-id", "entity-id", "template-id"].map($);
  const nodes = [...document.querySelectorAll("[data-node]")];
  const edges = [...document.querySelectorAll("[data-edge]")];
  const draftKey = "sms-workflow";
  const previewPrompt = $("preview-result").textContent;

  try {
    const draft = JSON.parse(localStorage.getItem("faheen:" + draftKey)) || {};
    fields.forEach(field => { field.value = draft.fields?.[field.id] ?? field.value; });
    edges.forEach(edge => edge.setAttribute("aria-pressed", draft.edges?.[edge.dataset.edge] !== false));
  } catch {
    $("sms-status").textContent = "The saved draft could not be loaded.";
  }

  function selectNode(active) {
    nodes.forEach(node => {
      node.setAttribute("aria-pressed", node === active);
      $(node.getAttribute("aria-controls")).hidden = node !== active;
    });
  }

  function refreshPreview() {
    $("character-count").textContent = `${[...$("sms-message").value].length} characters`;
    $("preview-result").textContent = previewPrompt;
    $("message-preview").hidden = true;
    $("message-preview").textContent = "";
    $("sms-status").textContent = "";
  }

  nodes.forEach(node => node.addEventListener("click", () => selectNode(node)));
  edges.forEach(edge => edge.addEventListener("click", () => {
    const connected = edge.getAttribute("aria-pressed") === "true";
    edge.setAttribute("aria-pressed", !connected);
    edge.firstElementChild.textContent = connected ? "+" : "→";
    refreshPreview();
  }));
  edges.forEach(edge => {
    if (edge.getAttribute("aria-pressed") === "false") edge.firstElementChild.textContent = "+";
  });
  fields.forEach(field => field.addEventListener("input", refreshPreview));
  $("character-count").textContent = `${[...$("sms-message").value].length} characters`;

  $("save-workflow").addEventListener("click", () => {
    const draft = {
      fields: Object.fromEntries(fields.map(field => [field.id, field.value])),
      edges: Object.fromEntries(edges.map(edge => [edge.dataset.edge, edge.getAttribute("aria-pressed") === "true"]))
    };
    try {
      localStorage.setItem("faheen:" + draftKey, JSON.stringify(draft));
      $("sms-status").textContent = "Draft saved in this browser.";
    } catch {
      $("sms-status").textContent = "This browser could not save the draft.";
    }
  });

  $("preview-workflow").addEventListener("click", () => {
    refreshPreview();
    const count = $("audience-size");
    const message = $("sms-message");
    if (edges.some(edge => edge.getAttribute("aria-pressed") === "false")) {
      $("preview-result").textContent = "Connect Audience to Message and Message to Delivery to preview the workflow.";
      return;
    }
    if (!count.validity.valid) {
      selectNode(nodes[0]);
      count.reportValidity();
      return;
    }
    if (!message.value.trim()) {
      selectNode(nodes[1]);
      $("preview-result").textContent = "Enter an SMS message to preview the workflow.";
      message.focus();
      return;
    }
    const recipients = count.valueAsNumber;
    $("preview-result").textContent = `${recipients.toLocaleString("en-IN")} sample ${recipients === 1 ? "recipient" : "recipients"} · 0 messages sent`;
    $("message-preview").textContent = message.value;
    $("message-preview").hidden = false;
  });
})();
