// ==============================================================================
// 1. SHARED: TAP / HOLD / DOUBLE-TAP ACTION HANDLING
// ==============================================================================
// Shared by SensorGraphCard and SensorBarCard so the hold/double-tap timing
// logic only lives in one place. `card` is the custom element instance
// (needs `_config` and `_hass`); `el` is the element that receives pointer
// events (each card's `ha-card`).
function getActionConfig(config, kind) {
  const configured = config[kind];
  if (configured) return configured;
  if (kind === "tap_action") {
    return config.entity ? { action: "more-info" } : { action: "none" };
  }
  return { action: "none" };
}

function handleCardAction(card, actionConfig) {
  if (!actionConfig || actionConfig.action === "none") return;
  const entityId = actionConfig.entity || card._config.entity;

  switch (actionConfig.action) {
    case "more-info":
      if (!entityId) return;
      card.dispatchEvent(
        new CustomEvent("hass-more-info", {
          detail: { entityId },
          bubbles: true,
          composed: true,
        })
      );
      break;
    case "navigate":
      if (!actionConfig.navigation_path) return;
      window.history.pushState(null, "", actionConfig.navigation_path);
      window.dispatchEvent(new CustomEvent("location-changed", { bubbles: false }));
      break;
    case "url":
      if (!actionConfig.url_path) return;
      window.open(actionConfig.url_path);
      break;
    case "toggle":
      if (!entityId || !card._hass) return;
      card._hass.callService(entityId.split(".")[0], "toggle", {
        entity_id: entityId,
      });
      break;
    case "call-service":
    case "perform-action": {
      const service = actionConfig.perform_action || actionConfig.service;
      if (!service || !card._hass) return;
      const [domain, svc] = service.split(".");
      card._hass.callService(
        domain,
        svc,
        actionConfig.data || actionConfig.service_data || {},
        actionConfig.target
      );
      break;
    }
    case "assist":
      card.dispatchEvent(
        new CustomEvent("hass-start-voice", { bubbles: true, composed: true })
      );
      break;
    default:
      break;
  }
}

function attachActionHandlers(card, el) {
  let holdTimer = null;
  let holdTriggered = false;
  let pendingTap = 0;
  let tapTimeout = null;

  const startPress = () => {
    holdTriggered = false;
    holdTimer = setTimeout(() => {
      holdTriggered = true;
      handleCardAction(card, getActionConfig(card._config, "hold_action"));
    }, 500);
  };
  const cancelPress = () => {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
  };
  const endPress = () => {
    cancelPress();
    if (holdTriggered) return;

    const doubleTapConfig = getActionConfig(card._config, "double_tap_action");
    if (doubleTapConfig.action === "none") {
      handleCardAction(card, getActionConfig(card._config, "tap_action"));
      return;
    }

    const now = Date.now();
    if (now - pendingTap < 250) {
      pendingTap = 0;
      if (tapTimeout) {
        clearTimeout(tapTimeout);
        tapTimeout = null;
      }
      handleCardAction(card, doubleTapConfig);
    } else {
      pendingTap = now;
      tapTimeout = setTimeout(() => {
        handleCardAction(card, getActionConfig(card._config, "tap_action"));
      }, 250);
    }
  };

  el.addEventListener("pointerdown", startPress);
  el.addEventListener("pointerup", endPress);
  el.addEventListener("pointercancel", cancelPress);
  el.addEventListener("pointerleave", cancelPress);
  el.addEventListener("contextmenu", (ev) => ev.preventDefault());
}

// ==============================================================================
// 2. SENSOR GRAPH CARD EDITOR
// ==============================================================================
class SensorGraphCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  setConfig(config) {
    this._config = config;
    this.render();
  }

  set hass(hass) {
    this._hass = hass;
    this.render();
  }

  render() {
    if (!this._hass || !this._config) return;

    if (!this._form) {
      this._form = document.createElement("ha-form");

      this._form.computeLabel = (s) =>
        s.label ||
        s.name.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
      this._form.addEventListener("value-changed", (ev) =>
        this._valueChanged(ev)
      );
      this.shadowRoot.appendChild(this._form);
    }

    const baseSchema = [
      { name: "entity", selector: { entity: {} } },
      { name: "name", selector: { text: {} } },
      { name: "icon", selector: { icon: {} } },
      { name: "icon_color", selector: { text: {} } },
      {
        name: "decimals",
        label: "State Decimals",
        selector: { number: { mode: "box" } },
      },
      {
        name: "use_thresholds",
        label: "Enable Color Thresholds",
        selector: { boolean: {} },
      },
      {
        type: "grid",
        name: "",
        schema: [
          { name: "tap_action", label: "Tap Action", selector: { ui_action: {} } },
          { name: "hold_action", label: "Hold Action", selector: { ui_action: {} } },
          {
            name: "double_tap_action",
            label: "Double Tap Action",
            selector: { ui_action: {} },
          },
        ],
      },
    ];

    if (this._config.use_thresholds) {
      this._form.schema = [
        ...baseSchema,
        {
          type: "grid",
          name: "",
          schema: [
            {
              name: "threshold_low",
              label: "Low Temp Value",
              selector: { number: { mode: "box" } },
            },
            {
              name: "color_low",
              label: "Low Color (Hex)",
              selector: { text: {} },
            },
            {
              name: "threshold_med",
              label: "Med Temp Value",
              selector: { number: { mode: "box" } },
            },
            {
              name: "color_med",
              label: "Med Color (Hex)",
              selector: { text: {} },
            },
            {
              name: "threshold_high",
              label: "High Temp Value",
              selector: { number: { mode: "box" } },
            },
            {
              name: "color_high",
              label: "High Color (Hex)",
              selector: { text: {} },
            },
          ],
        },
      ];
    } else {
      this._form.schema = [
        ...baseSchema,
        {
          name: "base_color",
          label: "Graph Color (Hex)",
          selector: { text: {} },
        },
      ];
    }

    this._form.hass = this._hass;

    this._form.data = {
      entity: this._config.entity || "",
      name: this._config.name || "CPU",
      icon: this._config.icon || "mdi:cpu-64-bit",
      icon_color: this._config.icon_color || "white",
      decimals: this._config.decimals !== undefined ? this._config.decimals : 0,
      use_thresholds: this._config.use_thresholds || false,
      base_color: this._config.base_color || "#669966",
      threshold_low:
        this._config.threshold_low !== undefined
          ? this._config.threshold_low
          : 40,
      color_low: this._config.color_low || "#669966",
      threshold_med:
        this._config.threshold_med !== undefined
          ? this._config.threshold_med
          : 60,
      color_med: this._config.color_med || "#f3d171",
      threshold_high:
        this._config.threshold_high !== undefined
          ? this._config.threshold_high
          : 80,
      color_high: this._config.color_high || "#ff5555",
      tap_action: this._config.tap_action || { action: "more-info" },
      hold_action: this._config.hold_action || { action: "none" },
      double_tap_action: this._config.double_tap_action || { action: "none" },
    };
  }

  _valueChanged(ev) {
    if (!this._config || !this._hass) return;
    const newConfig = Object.assign({}, this._config, ev.detail.value);
    const event = new CustomEvent("config-changed", {
      detail: { config: newConfig },
      bubbles: true,
      composed: true,
    });
    this.dispatchEvent(event);
  }
}
customElements.define("sensor-graph-card-editor", SensorGraphCardEditor);

// ==============================================================================
// 3. SENSOR GRAPH CARD
// ==============================================================================
class SensorGraphCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  static getConfigElement() {
    return document.createElement("sensor-graph-card-editor");
  }
  static getStubConfig() {
    return {
      entity: "",
      name: "CPU",
      icon: "mdi:cpu-64-bit",
      icon_color: "white",
      decimals: 0,
      use_thresholds: false,
    };
  }

  setConfig(config) {
    this._config = Object.assign({}, config);
    if (!this._config.entity) throw new Error("Please define an entity");
    if (!this.content) this._buildHTML();
    this._updateStaticUI();
    this._loadGraph();
  }

  _buildHTML() {
    const style = document.createElement("style");
    style.textContent = `
      ha-card {
        display: flex; flex-direction: row; align-items: stretch; overflow: hidden;
        background-color: var(--ha-card-background, var(--card-background-color, #1c1c1c));
        box-shadow: var(--ha-card-box-shadow, 0px 2px 1px -1px rgba(0,0,0,0.2), 0px 1px 1px 0px rgba(0,0,0,0.14), 0px 1px 3px 0px rgba(0,0,0,0.12));
        border-radius: var(--ha-card-border-radius, 12px);
        height: 56px; border: none; cursor: pointer;
      }
      .info-container {
        display: flex; align-items: center; padding: 0 12px 0 10px; flex: 1 1 0%; min-width: max-content; z-index: 2;
      }
      .icon-wrapper {
        display: flex; align-items: center; justify-content: center; width: 36px; height: 36px;
        border-radius: 50%; background-color: rgba(255, 255, 255, 0.12); margin-right: 8px; flex-shrink: 0;
      }
      ha-icon { display: flex; --mdc-icon-size: 24px; }
      .text-wrapper { display: flex; flex-direction: column; justify-content: center; white-space: nowrap; }
      .primary { font-weight: 500; font-size: 14px; color: var(--primary-text-color, #ffffff); letter-spacing: 0.1px; line-height: 1.2; }
      .secondary { font-weight: 400; font-size: 12px; color: var(--primary-text-color, #ffffff); margin-top: 2px; line-height: 1.2; }
      .graph-container {
        flex: 4 2 0%; height: 100%; display: flex; flex-direction: column; justify-content: flex-end;
        -webkit-mask-image: linear-gradient(to left, rgba(0,0,0,1) 50%, rgba(0,0,0,0));
        mask-image: linear-gradient(to left, rgba(0,0,0,1) 50%, rgba(0,0,0,0));
      }
      mini-graph-card { width: 100%; }
    `;

    this.content = document.createElement("ha-card");
    this.infoContainer = document.createElement("div");
    this.infoContainer.className = "info-container";
    const iconWrapper = document.createElement("div");
    iconWrapper.className = "icon-wrapper";
    this.iconElement = document.createElement("ha-icon");
    iconWrapper.appendChild(this.iconElement);
    const textWrapper = document.createElement("div");
    textWrapper.className = "text-wrapper";
    this.nameElement = document.createElement("div");
    this.nameElement.className = "primary";
    this.stateElement = document.createElement("div");
    this.stateElement.className = "secondary";
    textWrapper.appendChild(this.nameElement);
    textWrapper.appendChild(this.stateElement);
    this.infoContainer.appendChild(iconWrapper);
    this.infoContainer.appendChild(textWrapper);
    this.graphContainer = document.createElement("div");
    this.graphContainer.className = "graph-container";
    this.content.appendChild(this.infoContainer);
    this.content.appendChild(this.graphContainer);
    this.shadowRoot.appendChild(style);
    this.shadowRoot.appendChild(this.content);
    attachActionHandlers(this, this.content);
  }

  _updateStaticUI() {
    this.nameElement.innerText = this._config.name || "CPU";
    this.iconElement.setAttribute(
      "icon",
      this._config.icon || "mdi:cpu-64-bit"
    );
    this.iconElement.style.color = this._config.icon_color || "white";
  }

  // Config keys owned by the wrapper itself; everything else in the card
  // config is passed straight through to the underlying mini-graph-card so
  // its other options (aggregate_func, group_by, animate, font_size, ...)
  // work without needing to be re-implemented here.
  static RESERVED_KEYS = new Set([
    "type",
    "entity",
    "name",
    "icon",
    "icon_color",
    "decimals",
    "use_thresholds",
    "base_color",
    "threshold_low",
    "threshold_med",
    "threshold_high",
    "color_low",
    "color_med",
    "color_high",
    "tap_action",
    "hold_action",
    "double_tap_action",
  ]);

  async _loadGraph() {
    const helpers = await window.loadCardHelpers();
    const graphConfig = {
      type: "custom:mini-graph-card",
      entities: [this._config.entity],
      hours_to_show: 24,
      points_per_hour: 12,
      decimals: 0,
      line_width: 0,
      height: 60,
      show: {
        labels: false,
        name: false,
        icon: false,
        state: false,
        legend: false,
        points: false,
        fill: true,
      },
    };

    const passthrough = {};
    Object.keys(this._config).forEach((key) => {
      if (!SensorGraphCard.RESERVED_KEYS.has(key)) {
        passthrough[key] = this._config[key];
      }
    });
    // Merge `show` instead of replacing it outright, so overriding a single
    // flag (e.g. `show: { points: true }`) doesn't drop the compact defaults.
    if (passthrough.show) {
      graphConfig.show = Object.assign({}, graphConfig.show, passthrough.show);
      delete passthrough.show;
    }
    Object.assign(graphConfig, passthrough);

    // Actions are handled by the wrapper across the whole card row (see
    // _attachActionHandlers); keep mini-graph-card's own tap handling off so
    // clicks on the graph area don't also trigger its default more-info.
    graphConfig.tap_action = { action: "none" };
    graphConfig.hold_action = { action: "none" };
    graphConfig.double_tap_action = { action: "none" };

    if (this._config.use_thresholds) {
      graphConfig.color_thresholds = [
        {
          value:
            this._config.threshold_low !== undefined
              ? this._config.threshold_low
              : 40,
          color: this._config.color_low || "#669966",
        },
        {
          value:
            this._config.threshold_med !== undefined
              ? this._config.threshold_med
              : 60,
          color: this._config.color_med || "#f3d171",
        },
        {
          value:
            this._config.threshold_high !== undefined
              ? this._config.threshold_high
              : 80,
          color: this._config.color_high || "#ff5555",
        },
      ];
    } else {
      graphConfig.line_color = this._config.base_color || "#669966";
    }

    if (!this._graphCard) {
      this._graphCard = helpers.createCardElement(graphConfig);
      this.graphContainer.appendChild(this._graphCard);
      customElements.whenDefined("mini-graph-card").then(() => {
        setTimeout(() => {
          if (this._graphCard.shadowRoot) {
            const injectStyle = document.createElement("style");
            injectStyle.innerHTML = `
              ha-card { padding: 0 !important; margin: 0 !important; border-radius: 0 !important; background: transparent !important; box-shadow: none !important; border: none !important;}
              .graph__container { padding: 0 !important; margin: 0 !important; }
              .graph__container__svg svg g path[fill] { opacity: 1 !important; }
            `;
            this._graphCard.shadowRoot.appendChild(injectStyle);
          }
        }, 100);
      });
    } else {
      this._graphCard.setConfig(graphConfig);
    }
    if (this._hass) this._graphCard.hass = this._hass;
  }

  set hass(hass) {
    this._hass = hass;
    if (this._graphCard) this._graphCard.hass = hass;
    if (!this._config || !this._config.entity || !this.stateElement) return;
    const stateObj = hass.states[this._config.entity];
    if (stateObj) {
      let stateStr = stateObj.state;
      const uom = stateObj.attributes.unit_of_measurement || "";
      if (!isNaN(stateStr)) {
        const decimals =
          this._config.decimals !== undefined ? this._config.decimals : 0;
        stateStr = Number(stateStr).toFixed(decimals);
      }
      this.stateElement.innerText = `${stateStr} ${uom}`;
    }
  }

  getCardSize() {
    return 2;
  }
}
customElements.define("sensor-graph-card", SensorGraphCard);

// ==============================================================================
// 4. SENSOR BAR CARD EDITOR (For Load Percentage & Calculated Values)
// ==============================================================================
class SensorBarCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  setConfig(config) {
    this._config = config;
    this.render();
  }

  set hass(hass) {
    this._hass = hass;
    this.render();
  }

  render() {
    if (!this._hass || !this._config) return;

    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) =>
        s.label ||
        s.name.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
      this._form.addEventListener("value-changed", (ev) =>
        this._valueChanged(ev)
      );
      this.shadowRoot.appendChild(this._form);
    }

    const baseSchema = [
      { name: "entity", selector: { entity: {} } },
      { name: "name", selector: { text: {} } },
      { name: "icon", selector: { icon: {} } },
      { name: "icon_color", selector: { text: {} } },
      {
        type: "grid",
        name: "",
        schema: [
          {
            name: "decimals",
            label: "State Decimals",
            selector: { number: { mode: "box" } },
          },
          {
            name: "max_value",
            label: "Max Value (Optional)",
            selector: { number: { mode: "box" } },
          },
        ],
      },
      {
        name: "use_thresholds",
        label: "Enable Color Thresholds",
        selector: { boolean: {} },
      },
      {
        type: "grid",
        name: "",
        schema: [
          { name: "tap_action", label: "Tap Action", selector: { ui_action: {} } },
          { name: "hold_action", label: "Hold Action", selector: { ui_action: {} } },
          {
            name: "double_tap_action",
            label: "Double Tap Action",
            selector: { ui_action: {} },
          },
        ],
      },
    ];

    if (this._config.use_thresholds) {
      this._form.schema = [
        ...baseSchema,
        {
          type: "grid",
          name: "",
          schema: [
            {
              name: "threshold_low",
              label: "Low Load (% / Value)",
              selector: { number: { mode: "box" } },
            },
            {
              name: "color_low",
              label: "Low Color (Hex)",
              selector: { text: {} },
            },
            {
              name: "threshold_med",
              label: "Med Load (% / Value)",
              selector: { number: { mode: "box" } },
            },
            {
              name: "color_med",
              label: "Med Color (Hex)",
              selector: { text: {} },
            },
            {
              name: "threshold_high",
              label: "High Load (% / Value)",
              selector: { number: { mode: "box" } },
            },
            {
              name: "color_high",
              label: "High Color (Hex)",
              selector: { text: {} },
            },
          ],
        },
      ];
    } else {
      this._form.schema = [
        ...baseSchema,
        {
          name: "base_color",
          label: "Bar Color (Hex)",
          selector: { text: {} },
        },
      ];
    }

    this._form.hass = this._hass;

    this._form.data = {
      entity: this._config.entity || "",
      name: this._config.name || "Load",
      icon: this._config.icon || "mdi:gauge",
      icon_color: this._config.icon_color || "white",
      decimals: this._config.decimals !== undefined ? this._config.decimals : 0,
      max_value:
        this._config.max_value !== undefined ? this._config.max_value : null,
      use_thresholds: this._config.use_thresholds || false,
      base_color: this._config.base_color || "#ff5555",
      threshold_low:
        this._config.threshold_low !== undefined
          ? this._config.threshold_low
          : 0,
      color_low: this._config.color_low || "#669966",
      threshold_med:
        this._config.threshold_med !== undefined
          ? this._config.threshold_med
          : 70,
      color_med: this._config.color_med || "#f3d171",
      threshold_high:
        this._config.threshold_high !== undefined
          ? this._config.threshold_high
          : 90,
      color_high: this._config.color_high || "#ff5555",
      tap_action: this._config.tap_action || { action: "more-info" },
      hold_action: this._config.hold_action || { action: "none" },
      double_tap_action: this._config.double_tap_action || { action: "none" },
    };
  }

  _valueChanged(ev) {
    if (!this._config || !this._hass) return;
    const newConfig = Object.assign({}, this._config, ev.detail.value);
    const event = new CustomEvent("config-changed", {
      detail: { config: newConfig },
      bubbles: true,
      composed: true,
    });
    this.dispatchEvent(event);
  }
}
customElements.define("sensor-bar-card-editor", SensorBarCardEditor);

// ==============================================================================
// 5. SENSOR BAR CARD (Progress Background)
// ==============================================================================
class SensorBarCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  static getConfigElement() {
    return document.createElement("sensor-bar-card-editor");
  }
  static getStubConfig() {
    return {
      entity: "",
      name: "Load",
      icon: "mdi:gauge",
      icon_color: "white",
      decimals: 0,
      use_thresholds: false,
    };
  }

  setConfig(config) {
    this._config = Object.assign({}, config);
    if (!this._config.entity) throw new Error("Please define an entity");
    if (!this.content) this._buildHTML();
    this._updateStaticUI();
  }

  _buildHTML() {
    const style = document.createElement("style");
    style.textContent = `
      ha-card {
        display: flex; flex-direction: row; align-items: center; overflow: hidden;
        background-color: var(--ha-card-background, var(--card-background-color, #1c1c1c));
        box-shadow: var(--ha-card-box-shadow, 0px 2px 1px -1px rgba(0,0,0,0.2), 0px 1px 1px 0px rgba(0,0,0,0.14), 0px 1px 3px 0px rgba(0,0,0,0.12));
        border-radius: var(--ha-card-border-radius, 12px);
        height: 56px; border: none; padding: 0 12px 0 16px;
        transition: background 0.3s ease; cursor: pointer;
      }
      .icon-wrapper {
        display: flex; align-items: center; justify-content: center;
        margin-right: 12px; flex-shrink: 0;
      }
      ha-icon { display: flex; --mdc-icon-size: 24px; }
      .text-wrapper { display: flex; flex-direction: column; justify-content: center; white-space: nowrap; }
      .primary { font-weight: 500; font-size: 14px; color: var(--primary-text-color, #ffffff); letter-spacing: 0.1px; line-height: 1.2; }
      .secondary { font-weight: 400; font-size: 12px; color: var(--primary-text-color, #ffffff); margin-top: 2px; line-height: 1.2; }
    `;

    this.content = document.createElement("ha-card");
    const iconWrapper = document.createElement("div");
    iconWrapper.className = "icon-wrapper";
    this.iconElement = document.createElement("ha-icon");
    iconWrapper.appendChild(this.iconElement);
    const textWrapper = document.createElement("div");
    textWrapper.className = "text-wrapper";
    this.nameElement = document.createElement("div");
    this.nameElement.className = "primary";
    this.stateElement = document.createElement("div");
    this.stateElement.className = "secondary";
    textWrapper.appendChild(this.nameElement);
    textWrapper.appendChild(this.stateElement);
    this.content.appendChild(iconWrapper);
    this.content.appendChild(textWrapper);

    this.shadowRoot.appendChild(style);
    this.shadowRoot.appendChild(this.content);
    attachActionHandlers(this, this.content);
  }

  _updateStaticUI() {
    this.nameElement.innerText = this._config.name || "Load";
    this.iconElement.setAttribute("icon", this._config.icon || "mdi:gauge");
    this.iconElement.style.color = this._config.icon_color || "white";
  }

  // Helper to convert hex colors to RGB for the rgba() gradient interpolation
  _hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result
      ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(
          result[3],
          16
        )}`
      : "102, 153, 102";
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config || !this._config.entity || !this.stateElement) return;

    const stateObj = hass.states[this._config.entity];
    if (stateObj) {
      let stateStr = stateObj.state;
      const uom = stateObj.attributes.unit_of_measurement || "";
      let numericState = parseFloat(stateStr);

      if (!isNaN(numericState)) {
        const decimals =
          this._config.decimals !== undefined ? this._config.decimals : 0;
        stateStr = numericState.toFixed(decimals);

        // Calculate percentage for bar rendering
        let percent = numericState;
        if (this._config.max_value && this._config.max_value > 0) {
          percent = (numericState / this._config.max_value) * 100;
        }

        // 1. Determine the active color based on thresholds
        let activeHexColor = this._config.base_color || "#ff5555";

        if (this._config.use_thresholds) {
          const high =
            this._config.threshold_high !== undefined
              ? this._config.threshold_high
              : 90;
          const med =
            this._config.threshold_med !== undefined
              ? this._config.threshold_med
              : 70;

          if (percent >= high)
            activeHexColor = this._config.color_high || "#ff5555";
          else if (percent >= med)
            activeHexColor = this._config.color_med || "#f3d171";
          else activeHexColor = this._config.color_low || "#669966";
        }

        // 2. Generate the background gradient using the calculated percentage
        const rgbColor = this._hexToRgb(activeHexColor);
        const clampedPct = Math.min(Math.max(percent, 0), 100); // Keep between 0 and 100

        this.content.style.background = `linear-gradient(90deg, rgba(${rgbColor},0.25) 0%, rgba(${rgbColor},1) ${clampedPct}%, var(--ha-card-background, var(--card-background-color, #1c1c1c)) ${clampedPct}%)`;
      }

      this.stateElement.innerText = `${stateStr} ${uom}`.trim();
    }
  }

  getCardSize() {
    return 1;
  }
}
customElements.define("sensor-bar-card", SensorBarCard);

// ==============================================================================
// REGISTER BOTH CARDS
// ==============================================================================
window.customCards = window.customCards || [];
window.customCards.push({
  type: "sensor-graph-card",
  name: "Sensor Graph Card",
  preview: true,
  description:
    "A lightweight combined entity status and threshold-driven mini-graph.",
});
window.customCards.push({
  type: "sensor-bar-card",
  name: "Sensor Bar Card",
  preview: true,
  description:
    "A lightweight entity status card with a dynamic percentage background bar.",
});
