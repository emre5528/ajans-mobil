"use strict";
// Ortak araştırma paketi ekranı (#46 Aşama 11): serbest Türkçe talep (yazılı/sesli) → arastirma-paketi.yml → sonuç YALNIZCA bu cihaza
// şifreli. app.js (github, istekPaketi, paketAc, githubPaketi, tanima, konus, yazi, dugme) ve reklam.js (etiket, bolum, disBaglanti)
// yardımcılarını kullanır; yeni ağ hedefi eklemez. Çok şubeli işletmede tek netleştirme sorusu gelir; seçim yeniden gönderilir.

const ARASTIRMA_BOLUMLER = [["olcumler", "Ölçülenler"], ["iddialar", "Firma iddiaları (doğrulanmadı)"], ["hipotezler", "Hipotezler (test edilecek)"],
    ["cozumler", "Çözüm önerileri (fiyat TAHMİN)"], ["sorular", "Görüşme soruları"], ["eksik_veri", "Eksik veri"]];
const MODUL_DURUM = {tamamlandi: "tamam", hata: "hata", atlandi: "atlandı"};

function arastirmaCiz(p) {
    const kok = eleman("arastirma-sonuc");
    kok.replaceChildren();
    if (!p || !p.moduller) return;
    const ust = bolum((p.isletme && p.isletme.ad || "") + (p.isletme && p.isletme.konum ? " · " + p.isletme.konum : ""),
        "Görev " + p.gorev_id + " · " + p.sure_s + " sn · hafıza: " + (p.hafiza || "—"));
    const d = document.createElement("div");
    d.className = "satir";
    for (const [m, x] of Object.entries(p.moduller)) {
        const e = etiket(m + ": " + (MODUL_DURUM[x.durum] || x.durum) + (x.yeniden_kullanildi ? " (hafıza)" : ""), x.durum === "tamamlandi" ? "gercek_bulgu" : "tahmin");
        if (x.neden) e.title = x.neden;
        d.append(e);
    }
    ust.append(d);
    kok.append(ust);
    for (const [anahtar, baslik] of ARASTIRMA_BOLUMLER) {
        const liste = p[anahtar] || [];
        if (!liste.length) continue;
        const b = bolum(baslik + " (" + liste.length + ")");
        const ul = document.createElement("ul");
        for (const x of liste.slice(0, 40)) {
            const li = document.createElement("li");
            if (typeof x === "string") { li.append(yazi("span", x)); ul.append(li); continue; }
            li.append(yazi("span", (x.metin || x.soru || "")));
            if (x.basari_olcutu || x.olcut) li.append(yazi("small", " · ölçüt: " + (x.basari_olcutu || x.olcut)));
            if (x.kaynak) { li.append(yazi("span", " ")); li.append(disBaglanti("kaynak", x.kaynak)); }
            ul.append(li);
        }
        b.append(ul);
        kok.append(b);
    }
}

function arastirmaSoru(v) {   // çok şubeli işletme: seçenek düğmeleri → aynı talebi konumla yeniden gönder
    const kok = eleman("arastirma-sonuc");
    kok.replaceChildren(yazi("p", v.soru, "r-uyari"));
    const s = document.createElement("div");
    s.className = "satir";
    for (const k of v.secenekler || []) s.append(dugme(k, () => { eleman("arastirma-konum").value = k; arastirmaBaslat(); }));
    kok.append(s);
}

async function arastirmaSonucu(numara, belirtec, bas) {
    for (let i = 0; i < 240; i++) {   // ~60 dk
        const is = await (await github("/runs/" + numara, belirtec)).json();
        if (is.status === "completed") {
            const liste = await (await github("/runs/" + numara + "/artifacts", belirtec)).json();
            const p = liste.artifacts.find(a => !a.expired && a.name === "ajans-arastirma");
            if (!p) throw new Error("Araştırma sonucu üretilemedi (" + is.conclusion + ").");
            return paketAc(await githubPaketi(await github("/artifacts/" + p.id + "/zip", belirtec, null, true)), null);
        }
        eleman("arastirma-bilgi").textContent = "Araştırılıyor (yalnız gerekli modüller; hafızadaki güncel sonuçlar yeniden kullanılır)… " + Math.round((Date.now() - bas) / 60000) + " dk";
        await new Promise(t => setTimeout(t, i < 4 ? 10000 : 15000));
    }
    throw new Error("Araştırma 60 dakikada bitmedi; GitHub Actions'ta 'Ajans Araştırma Paketi' çalıştırmasını kontrol edin.");
}

async function arastirmaBaslat() {
    if (githubIslemSuruyor) return;
    const ad = eleman("arastirma-ad").value.trim(), talep = eleman("arastirma-talep").value.trim();
    if (ad.length < 2) { eleman("arastirma-bilgi").textContent = "İşletme adını yazın."; return; }
    const web = eleman("arastirma-web").value.trim();
    if (web && !/^https?:\/\/\S+$/i.test(web)) { eleman("arastirma-bilgi").textContent = "Web adresi https:// ile başlamalı."; return; }
    const istek = {kip: "arastirma", talep: (talep || "araştır").slice(0, 600), ad: ad.slice(0, 160), web: web.slice(0, 300),
        sektor: eleman("arastirma-sektor").value.trim().slice(0, 100), konum: eleman("arastirma-konum").value.trim().slice(0, 120)};
    githubKilit(true); eleman("arastirma-baslat").disabled = true;
    const bas = Date.now();
    try {
        const belirtec = githubBelirteci();
        const cevap = await github("/workflows/arastirma-paketi.yml/dispatches", belirtec, {ref: "main", inputs: {paket: await istekPaketi(istek, belirtec, null)}});
        const numara = String((await cevap.json().catch(() => ({}))).workflow_run_id || "");
        if (!calistirmaKodu.test(numara)) throw new Error("Çalıştırma numarası alınamadı.");
        eleman("arastirma-bilgi").textContent = "Araştırma başladı.";
        const v = await arastirmaSonucu(numara, belirtec, bas);
        if (v.hata) throw new Error(v.hata);
        if (v.durum === "soru") { arastirmaSoru(v); eleman("arastirma-bilgi").textContent = "Konum netleşmeli."; konus(v.soru); return; }
        arastirmaCiz(v);
        eleman("arastirma-bilgi").textContent = "Araştırma bitti.";
        const lab = (v.olcumler || []).filter(x => x.sinif === "laboratuvar_olcumu").length, kay = (v.olcumler || []).length - lab;
        konus("Araştırma bitti. " + lab + " laboratuvar ölçümü, " + kay + " kaynaklı bulgu, " + (v.cozumler || []).length + " çözüm önerisi.");
    } catch (hata) {
        eleman("arastirma-bilgi").textContent = hata.message || "İşlem tamamlanamadı.";
    } finally {
        githubKilit(false); eleman("arastirma-baslat").disabled = false;
    }
}

eleman("arastirma-baslat").addEventListener("click", arastirmaBaslat);
eleman("arastirma-mikrofon").addEventListener("click", () => {
    if (!tanima) { eleman("arastirma-bilgi").textContent = "Bu tarayıcı sesli girişi desteklemiyor; yazın."; return; }
    const k = new tanima(); k.lang = "tr-TR"; k.interimResults = false;
    k.onresult = o => { eleman("arastirma-talep").value = Array.from(o.results).map(x => x[0].transcript).join(" ").trim(); eleman("arastirma-bilgi").textContent = "Anlaşıldı. İşletme adını kontrol edip Başlat'a dokunun."; };
    k.onerror = o => { eleman("arastirma-bilgi").textContent = SES_HATA[o.error] || ("Ses hatası: " + o.error); };
    k.start(); eleman("arastirma-bilgi").textContent = "Dinliyorum… Örn. “rakiplerini ve reklamlarını araştır, çözüm ve teklif hazırla”";
});
