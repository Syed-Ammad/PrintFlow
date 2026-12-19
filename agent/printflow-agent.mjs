#!/usr/bin/env node
// PrintFlow Local Print Agent (zero external dependencies, Node.js 18+)
// Connects outbound to PrintFlow server over HTTPS, discovers local Windows/Linux printers,
// and prints queued jobs silently with exact customer settings (copies, duplex, color, page range, orientation).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, 'config.json');

function loadConfig() {
  let fileCfg = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    } catch (e) {
      console.error('Could not parse config.json:', e.message);
    }
  }
  const serverUrl = String(process.env.PRINTFLOW_SERVER || fileCfg.serverUrl || '').replace(/\/+$/, '');
  const token = String(process.env.PRINTFLOW_AGENT_TOKEN || fileCfg.token || '').trim();
  const sumatraPath = String(process.env.SUMATRA_PATH || fileCfg.sumatraPath || path.join(__dirname, 'SumatraPDF.exe'));
  const pollMs = Math.max(1500, Math.min(30000, Number(process.env.POLL_MS || fileCfg.pollMs || 2500)));
  return { serverUrl, token, sumatraPath, pollMs };
}

async function listLocalPrinters() {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', 'Get-Printer | Select-Object -ExpandProperty Name'],
        { timeout: 10000 }
      );
      return stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    }
    const { stdout } = await execFileAsync('lpstat', ['-a'], { timeout: 10000 });
    return stdout.split(/\r?\n/).map((line) => line.split(/\s+/)[0]).filter(Boolean);
  } catch {
    return [];
  }
}

function buildSumatraSettings(job) {
  const parts = [];
  if (job.copies > 1) parts.push(`${job.copies}x`);
  parts.push(job.duplex ? 'duplex' : 'simplex');
  parts.push(job.color ? 'color' : 'monochrome');
  if (job.orientation === 'portrait' || job.orientation === 'landscape') {
    parts.push(job.orientation);
  }
  if (job.size) parts.push(`paper=${job.size}`);
  if (job.pageRange) parts.push(job.pageRange.replace(/\s+/g, ''));
  return parts.join(',');
}

async function printFileWindows(filePath, job, sumatraPath) {
  if (fs.existsSync(sumatraPath)) {
    const args = [];
    if (job.printerName) {
      args.push('-print-to', job.printerName);
    } else {
      args.push('-print-to-default');
    }
    const settings = buildSumatraSettings(job);
    if (settings) args.push('-print-settings', settings);
    args.push('-silent', filePath);
    await execFileAsync(sumatraPath, args, { timeout: 120000 });
    return;
  }

  // Fallback to Windows shell PrintTo if SumatraPDF.exe is not present
  const copies = Math.max(1, Number(job.copies) || 1);
  for (let i = 0; i < copies; i++) {
    const psCmd = job.printerName
      ? `Start-Process -FilePath '${filePath.replace(/'/g, "''")}' -Verb PrintTo -ArgumentList '"${job.printerName.replace(/"/g, '')}"' -WindowStyle Hidden -Wait`
      : `Start-Process -FilePath '${filePath.replace(/'/g, "''")}' -Verb Print -WindowStyle Hidden -Wait`;
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], { timeout: 120000 });
  }
}

async function printFileUnix(filePath, job) {
  const args = [];
  if (job.printerName) args.push('-d', job.printerName);
  if (job.copies > 1) args.push('-n', String(job.copies));
  args.push('-o', job.duplex ? 'sides=two-sided-long-edge' : 'sides=one-sided');
  if (job.size) args.push('-o', `media=${job.size}`);
  if (job.orientation === 'landscape') args.push('-o', 'landscape');
  if (job.pageRange) args.push('-P', job.pageRange.replace(/\s+/g, ''));
  args.push(filePath);
  await execFileAsync('lp', args, { timeout: 120000 });
}

async function processJob(cfg, job) {
  const tmpFile = path.join(os.tmpdir(), `printflow-job-${job.id}-${Date.now()}.${job.ext || 'pdf'}`);
  console.log(`[PrintFlow Agent] Printing Job #${job.id} (${job.orderNo}: ${job.fileName}) -> ${job.printerName || 'OS Default'} (${job.copies}x, ${job.duplex ? 'double' : 'single'})`);

  try {
    const res = await fetch(`${cfg.serverUrl}/api/agent/jobs/${job.id}/file`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
    });
    if (!res.ok) throw new Error(`File download failed (HTTP ${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(tmpFile, buf);

    if (process.platform === 'win32') {
      await printFileWindows(tmpFile, job, cfg.sumatraPath);
    } else {
      await printFileUnix(tmpFile, job);
    }

    await fetch(`${cfg.serverUrl}/api/agent/jobs/${job.id}/status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.token}`,
      },
      body: JSON.stringify({ status: 'done' }),
    });
    console.log(`[PrintFlow Agent] Job #${job.id} completed.`);
  } catch (err) {
    console.error(`[PrintFlow Agent] Job #${job.id} failed:`, err.message);
    try {
      await fetch(`${cfg.serverUrl}/api/agent/jobs/${job.id}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.token}`,
        },
        body: JSON.stringify({ status: 'failed', error: err.message }),
      });
    } catch {}
  } finally {
    try { fs.rmSync(tmpFile, { force: true }); } catch {}
  }
}

async function main() {
  const cfg = loadConfig();
  if (!cfg.serverUrl || !cfg.token) {
    console.error('Missing serverUrl or token. Run install-windows.bat or create agent/config.json.');
    process.exit(1);
  }
  console.log(`[PrintFlow Agent] Starting -> ${cfg.serverUrl} (poll every ${cfg.pollMs}ms)`);

  let printers = await listLocalPrinters();
  let lastPrinterRefresh = Date.now();
  console.log(`[PrintFlow Agent] Discovered printers (${printers.length}):`, printers.join(', ') || 'none');

  while (true) {
    try {
      const now = Date.now();
      let sendPrinters;
      if (now - lastPrinterRefresh >= 30_000) {
        printers = await listLocalPrinters();
        lastPrinterRefresh = now;
        sendPrinters = printers;
      } else if (lastPrinterRefresh === now) {
        sendPrinters = printers;
      }

      const res = await fetch(`${cfg.serverUrl}/api/agent/poll`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.token}`,
        },
        body: JSON.stringify(sendPrinters ? { printers: sendPrinters } : { printers }),
      });

      if (res.status === 401) {
        console.error('[PrintFlow Agent] Token rejected (401). Check your Pairing Token in Dashboard -> Shop.');
        await new Promise((r) => setTimeout(r, 10_000));
        continue;
      }

      const data = await res.json().catch(() => ({}));
      if (data.job) {
        await processJob(cfg, data.job);
        continue; // immediately poll for next queued document
      }
    } catch (e) {
      console.error('[PrintFlow Agent] Poll error:', e.message);
    }
    await new Promise((r) => setTimeout(r, cfg.pollMs));
  }
}

main();
