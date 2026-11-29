import { chosenCurrency, onCurrencyChange, setCurrency } from "../../lib/currency.js";

class CurrencyPickerElement extends HTMLElement {
  connectedCallback() {
    const select = this.querySelector("select");
    select.value = chosenCurrency() ?? "";
    // Chosen on another device, from the account.
    onCurrencyChange((code) => {
      select.value = code ?? "";
    });
    select.addEventListener("change", () => setCurrency(select.value || null));
  }
}

customElements.define("ev-currency-picker", CurrencyPickerElement);

export { CurrencyPickerElement };
