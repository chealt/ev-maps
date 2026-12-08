// Generic searchable dropdown (<ev-searchable-select>) for forms.
// Submits the selected option's value via a hidden <input> while displaying
// human-readable labels in the combobox and listbox.

class SearchableSelect extends HTMLElement {
  connectedCallback() {
    this.input = this.querySelector("input.searchable-select-input");
    this.hiddenInput = this.querySelector('input[type="hidden"]');
    this.listbox = this.querySelector('[role="listbox"]');
    this.options = [...this.querySelectorAll('[role="option"]')];
    this.activeIndex = -1;

    if (!this.input || !this.hiddenInput || !this.listbox) {
      return;
    }

    this.input.addEventListener("focus", () => {
      this.open();
      this.filter("");
      this.input.select();
    });

    this.input.addEventListener("click", () => {
      if (!this.isOpen()) {
        this.open();
        this.filter("");
      }
    });

    this.input.addEventListener("input", () => {
      const query = this.input.value.trim();
      if (!query) {
        this.setSelection("", "");
      }
      this.open();
      this.filter(query);
    });

    this.input.addEventListener("keydown", (event) => this.onKeydown(event));

    this.input.addEventListener("blur", () => {
      this.close();
      this.restoreInput();
    });

    this.listbox.addEventListener("mousedown", (event) => {
      // Prevent blur before the option click is handled.
      event.preventDefault();
      const option = event.target.closest('[role="option"]');
      if (option) {
        this.choose(option);
      }
    });
  }

  isOpen() {
    return !this.listbox.hidden;
  }

  open() {
    this.listbox.hidden = false;
    this.input.setAttribute("aria-expanded", "true");
  }

  close() {
    this.listbox.hidden = true;
    this.input.setAttribute("aria-expanded", "false");
    this.setActive(-1);
  }

  visibleOptions() {
    return this.options.filter((opt) => !opt.hidden);
  }

  filter(query) {
    const q = query.toLowerCase();
    for (const option of this.options) {
      const value = (option.dataset.value ?? "").toLowerCase();
      const label = (option.dataset.label ?? "").toLowerCase();
      const detail = (option.dataset.detail ?? "").toLowerCase();
      const matches = !q || label.includes(q) || value.includes(q) || detail.includes(q);
      option.hidden = !matches;
    }
    this.setActive(-1);
  }

  setActive(index) {
    const visible = this.visibleOptions();
    for (const option of this.options) {
      option.classList.remove("active");
    }
    if (index < 0 || index >= visible.length) {
      this.activeIndex = -1;
      this.input.removeAttribute("aria-activedescendant");
      return;
    }
    this.activeIndex = index;
    const active = visible[index];
    active.classList.add("active");
    this.input.setAttribute("aria-activedescendant", active.id);
    active.scrollIntoView({ block: "nearest" });
  }

  setSelection(value, label) {
    this.hiddenInput.value = value;
    for (const option of this.options) {
      option.setAttribute("aria-selected", option.dataset.value === value ? "true" : "false");
    }
    this.input.value = value ? label : "";
  }

  choose(option) {
    const value = option.dataset.value ?? "";
    const label = option.dataset.label ?? "";
    this.setSelection(value, label);
    this.close();
  }

  restoreInput() {
    const current = this.hiddenInput.value;
    if (!current) {
      this.input.value = "";
      return;
    }
    const match = this.options.find((opt) => opt.dataset.value === current);
    this.input.value = match ? (match.dataset.label ?? current) : current;
  }

  onKeydown(event) {
    const visible = this.visibleOptions();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!this.isOpen()) {
        this.open();
        this.filter(this.input.value.trim());
      }
      const next = this.visibleOptions();
      if (next.length > 0) {
        this.setActive((this.activeIndex + 1) % next.length);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!this.isOpen()) {
        this.open();
        this.filter(this.input.value.trim());
      }
      const next = this.visibleOptions();
      if (next.length > 0) {
        this.setActive((this.activeIndex - 1 + next.length) % next.length);
      }
    } else if (event.key === "Enter" && this.isOpen()) {
      if (this.activeIndex >= 0 && visible[this.activeIndex]) {
        event.preventDefault();
        this.choose(visible[this.activeIndex]);
      } else if (visible.length === 1) {
        event.preventDefault();
        this.choose(visible[0]);
      }
    } else if (event.key === "Escape" && this.isOpen()) {
      event.preventDefault();
      this.close();
      this.restoreInput();
    }
  }
}

if (!customElements.get("ev-searchable-select")) {
  customElements.define("ev-searchable-select", SearchableSelect);
}
