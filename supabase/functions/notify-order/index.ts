// ==========================================================================
// SNGK. — Supabase Edge Function: notify-order
// Mengirim notifikasi pesanan baru otomatis ke Telegram Bot &/atau Discord Webhook
//
// Cara deploy (opsional, lewat Supabase CLI):
//   supabase secrets set TELEGRAM_BOT_TOKEN="xxx" TELEGRAM_CHAT_ID="xxx"
//   supabase secrets set DISCORD_WEBHOOK_URL="https://discord.com/api/webhooks/..."
//   supabase functions deploy notify-order --no-verify-jwt
// ==========================================================================

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function formatRp(n: number) {
  return 'Rp ' + Math.max(0, Math.round(Number(n) || 0)).toLocaleString('id-ID');
}

function escapeHtml(str: unknown) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const kind = body.kind === 'po' ? 'OPEN PO' : body.kind === 'waitlist' ? 'WAITLIST' : 'ORDER BARU';
    const itemsList = Array.isArray(body.items) && body.items.length
      ? body.items
          .map((i: { sku?: string; name?: string; size?: string; qty?: number }) => `• ${i.sku || ''} ${i.name || ''} (${i.size || '-'}) x${i.qty || 1}`)
          .join('\n')
      : '';

    const plainLines = [
      `🛍️ SNGK. — ${kind}`,
      body.code ? `Invoice: #${body.code}` : '',
      body.name ? `Nama: ${body.name}` : '',
      body.phone ? `Kontak: ${body.phone}` : '',
      body.address ? `Alamat: ${body.address}` : '',
      body.shippingZone ? `Zona: ${body.shippingZone} (${formatRp(body.shippingCost || 0)})` : '',
      itemsList ? `\nItem:\n${itemsList}` : '',
      body.notes ? `\nCatatan: ${body.notes}` : '',
      typeof body.total === 'number' ? `\nTotal: ${formatRp(body.total)}` : '',
      body.waAdmin ? `Admin Tujuan: ${body.waAdmin}` : '',
    ].filter(Boolean).join('\n');

    const htmlLines = [
      `🛍️ <b>SNGK. — ${escapeHtml(kind)}</b>`,
      body.code ? `Invoice: <b>#${escapeHtml(body.code)}</b>` : '',
      body.name ? `Nama: ${escapeHtml(body.name)}` : '',
      body.phone ? `Kontak: ${escapeHtml(body.phone)}` : '',
      body.address ? `Alamat: ${escapeHtml(body.address)}` : '',
      body.shippingZone ? `Zona: ${escapeHtml(body.shippingZone)} (${escapeHtml(formatRp(body.shippingCost || 0))})` : '',
      itemsList ? `\nItem:\n${escapeHtml(itemsList)}` : '',
      body.notes ? `\nCatatan: ${escapeHtml(body.notes)}` : '',
      typeof body.total === 'number' ? `\nTotal: <b>${escapeHtml(formatRp(body.total))}</b>` : '',
      body.waAdmin ? `Admin Tujuan: ${escapeHtml(body.waAdmin)}` : '',
    ].filter(Boolean).join('\n');

    const results: Record<string, string> = {};

    // Telegram Bot Notification (HTML mode escaped: aman dari karakter _ * [ ] pada nama/alamat)
    const tgToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
    const tgChat = Deno.env.get('TELEGRAM_CHAT_ID');
    if (tgToken && tgChat) {
      const r = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: tgChat,
          text: htmlLines,
          parse_mode: 'HTML',
        }),
      });
      results.telegram = r.ok ? 'sent' : `error_${r.status}`;
    }

    // Discord Webhook Notification
    const discordUrl = Deno.env.get('DISCORD_WEBHOOK_URL');
    if (discordUrl) {
      const r = await fetch(discordUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: plainLines,
        }),
      });
      results.discord = r.ok ? 'sent' : `error_${r.status}`;
    }

    return new Response(JSON.stringify({ ok: true, results }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    });
  }
});
