# PrintFlow Local Print Agent (Phase 5)

The **PrintFlow Print Agent** enables **1-click silent printing** directly from the PrintFlow Dashboard to any printer installed on the shopkeeper's Windows (or Linux/macOS) PC — no new tab and no `Ctrl+P` popup.

## Windows Setup (2 Minutes, Auto-Starts on Boot)
1. Ensure **Node.js 18+ LTS** is installed on the shop's Windows PC.
2. In your PrintFlow Dashboard -> **Shop** tab -> **1-Click Print Agent**, click **Generate Pairing Token** and copy the token.
3. Copy this `agent/` folder to the shopkeeper's PC (e.g. `C:\PrintFlowAgent\`).
4. Double-click **`install-windows.bat`**, press Enter for your Server URL, and paste the **Pairing Token**.
5. The installer automatically:
   - Saves `config.json`
   - Downloads portable `SumatraPDF.exe` for silent PDF/image printing with exact copies, single/double-sided, color/B&W, and page-range support
   - Adds a silent launcher (`PrintFlowAgent.vbs`) to **Windows Startup** so it starts automatically every time the PC boots
   - Starts the agent immediately
6. Return to **Dashboard -> Shop** -> verify **`Online`** status -> map your printers (e.g. Default, A4 B&W, A4 Colour, A3) -> toggle **1-Click Auto Print** **ON** -> click **Save**.

## Switching Back to Manual Mode
Toggle **1-Click Auto Print** **OFF** in **Dashboard -> Shop** anytime to return to manual browser **Open -> `Ctrl+P`** printing.

## Linux / macOS Testing
```bash
PRINTFLOW_SERVER=https://your-domain.com PRINTFLOW_AGENT_TOKEN=pf_ag_... node agent/printflow-agent.mjs
```
