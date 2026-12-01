"use strict";
// Lead Hunter ekranı: sektör + konum (yazılı/sesli) → lead.yml → sonuç YALNIZCA bu cihaza şifreli döner. app.js (github,
// istekPaketi, paketAc, githubPaketi, tanima, konus, yazi, dugme) ve reklam.js (etiket, bolum, disBaglanti) yardımcılarını
// kullanır; yeni ağ hedefi eklemez. İşletmelerle temas kurulmaz; iletişim bilgisi yalnızca görüntülenir.

const LEAD_DIZIN = "ajans-lead-dizin";
const LEAD_SINIF = {dogrulanmis: "Doğrulandı", tahmin: "Tahmin", gorusmede_dogrula: "Görüşmede doğrula", kismen: "Kısmen", dogrulanamadi: "Doğrulanamadı"};
const LEAD_DURUM = {tamamlandi: "Tamamlandı", kismi: "Kısmi", eksik: "Eksik"};
let leadHafiza = [];

function leadDb(islem) {
    return new Promise((tamam, hata) => {
        const ac = indexedDB.open("ajans-lead", 1);
        ac.onupgradeneeded = () => ac.result.createObjectStore("aramalar");
        ac.onerror = () => hata(ac.error);
        ac.onsuccess = () => {
            const tx = ac.result.transaction("aramalar", "readwrite");
            const istek = islem(tx.objectStore("aramalar"));
            tx.oncomplete = () => { ac.result.close(); tamam(istek?.result); };
            tx.onerror = () => { ac.result.close(); hata(tx.error); };
        };
    });
}
function leadDizin() { try { return JSON.parse(localStorage.getItem(LEAD_DIZIN) || "[]"); } catch { return []; } }
async function leadSakla(r) {
    const anahtar = r.kimlik + "@" + r.tarih;
    await leadDb(s => s.put(r, anahtar));
    const d = [{anahtar, kimlik: r.kimlik, sektor: r.sektor, konum: r.konum, tarih: r.tarih, durum: r.durum, lead: r.leadler.length},
        ...leadDizin().filter(x => x.anahtar !== anahtar)];
    for (const x of d.slice(10)) await leadDb(s => s.delete(x.anahtar));
    localStorage.setItem(LEAD_DIZIN, JSON.stringify(d.slice(0, 10)));
}

function leadIletisim(il) {
    const k = document.createElement("div");
    k.className = "r-kanit";
    for (const x of [...(il.telefon || []), ...(il.eposta || [])]) {
        const p = document.createElement("p");
        p.append(yazi("strong", x.deger + " "), etiket(LEAD_SINIF[x.durum] || x.durum, x.durum === "dogrulanmis" ? "gercek_bulgu" : "tahmin"),
            yazi("span", " "), disBaglanti("kaynak", x.kaynak));
        k.append(p);
    }
    if (il.adres?.deger) k.append(yazi("p", "Adres: " + il.adres.deger + " (" + (LEAD_SINIF[il.adres.durum] || il.adres.durum) + ")"));
    if (!k.childNodes.length) k.append(yazi("p", "Kurumsal iletişim bulunamadı — görüşmeden önce doğrulayın.", "yardim"));
    return k;
}

function leadCiz(r) {
    const kok = eleman("lead-sonuc");
    kok.replaceChildren();
    if (!r || !Array.isArray(r.leadler)) return;
    const ust = bolum(r.sektor + " · " + r.konum, (LEAD_DURUM[r.durum] || r.durum) + " — " + r.durum_aciklama);
    ust.append(yazi("p", r.uyari, "r-uyari"));
    kok.append(ust);
    const iyi = bolum("En güçlü 5 potansiyel müşteri", "Puan = ihtiyaç + ulaşılabilirlik + ticari sinyal (TAHMİN).");
    for (const x of r.en_iyi || []) {
        const a = document.createElement("article");
        a.className = "panel";
        a.dataset.testid = "lead-en-iyi";
        a.append(yazi("h3", x.ad + " — " + x.puan.toplam + "/100" + (x.isletme_kodu ? " · " + x.isletme_kodu : "")));
        if (x.web) a.append(disBaglanti(x.web, x.web));
        if (x.model?.acilis) a.append(yazi("p", "Açılış: " + x.model.acilis));
        a.append(yazi("h3", "İletişim"), leadIletisim(x.iletisim));
        a.append(yazi("h3", "İhtiyaçlar"));
        const ih = document.createElement("ul");
        for (const s of x.ihtiyaclar) ih.append(yazi("li", s));
        a.append(ih);
        if (x.rakip_analizi?.length) {
            a.append(yazi("h3", "Rakip analizi"));
            const ul = document.createElement("ul");
            for (const k of x.rakip_analizi) ul.append(yazi("li", k.ad + (k.ustun_oldugu.length ? ": " + k.ustun_oldugu.join(", ") + " var" : ": belirgin üstünlük yok")));
            a.append(ul);
        }
        a.append(yazi("h3", "Ticari fırsatlar"));
        const fr = document.createElement("ul");
        for (const f of x.firsatlar) fr.append(yazi("li", f.puan + " · " + f.baslik + " — " + f.aciklama));
        a.append(fr);
        if (x.cozumler?.length) {
            a.append(yazi("h3", "Çözüm önerileri (fiyat TAHMİN)"));
            const cz = document.createElement("ul");
            for (const c of x.cozumler) cz.append(yazi("li", c.ad + ": " + c.satis_fiyati.map(n => n.toLocaleString("tr-TR")).join("–") + " TL + aylık " + c.aylik_abonelik.toLocaleString("tr-TR") + " TL"));
            a.append(cz);
        }
        a.append(yazi("h3", "Görüşme soruları"));
        const sr = document.createElement("ol");
        for (const s of x.sorular) sr.append(yazi("li", s.soru));
        a.append(sr);
        iyi.append(a);
    }
    kok.append(iyi);
    const tum = bolum("Tüm işletmeler (" + r.leadler.length + ")", "Doğrulandı = kurumsal iletişim resmî sitede görüldü (kaynak + tarih).");
    const l = document.createElement("div");
    l.className = "liste";
    for (const x of r.leadler) {
        const a = document.createElement("article");
        a.append(yazi("strong", x.ad + " · " + x.puan.toplam + "/100"), yazi("p", (x.adres || "") + (x.web ? " · " + x.web : " · web sitesi yok")),
            etiket(LEAD_SINIF[x.iletisim.ozet] || x.iletisim.ozet, x.iletisim.ozet === "dogrulanmis" ? "gercek_bulgu" : "tahmin"));
        if (x.en_iyi) a.append(etiket("ilk 5", "oneri"));
        l.append(a);
    }
    tum.append(l);
    kok.append(tum);
    const er = bolum("Erişim durumu");
    const eu = document.createElement("ul");
    for (const e of r.erisim || []) eu.append(yazi("li", e.kaynak + ": " + e.durum + (e.neden ? " — " + e.neden : "")));
    er.append(eu);
    kok.append(er);
}

function leadGecmisCiz() {
    const l = eleman("lead-gecmis");
    l.replaceChildren();
    const yerel = leadDizin();
    const bilinen = new Set(yerel.map(x => x.kimlik + "@" + x.tarih));
    const d = [...yerel.map(x => ({...x, yer: "cihaz"})), ...leadHafiza.filter(x => !bilinen.has(x.kimlik + "@" + x.tarih)).map(x => ({...x, yer: "hafiza"}))]
        .sort((a, b) => String(b.tarih).localeCompare(String(a.tarih)));
    if (!d.length) { l.append(yazi("p", "Henüz kayıtlı arama yok.", "yardim")); return; }
    for (const x of d) {
        const a = document.createElement("article");
        a.append(yazi("strong", x.sektor + " · " + x.konum), yazi("p", new Date(x.tarih).toLocaleString("tr-TR") + " · " + (LEAD_DURUM[x.durum] || x.durum) + " · " + x.lead + " işletme"),
            etiket(x.yer === "cihaz" ? "bu cihazda" : "şifreli hafızada"));
        const s = document.createElement("div");
        s.className = "satir";
        s.append(dugme("Aç", async () => {
            if (x.yer === "cihaz") leadCiz(await leadDb(st => st.get(x.anahtar)));
            else { const r = await leadIs({kip: "lead-ac", kimlik: x.kimlik, tarih: x.tarih}, "Kayıt şifreli hafızadan açılıyor…"); if (r) { await leadSakla(r); leadCiz(r); leadGecmisCiz(); } }
            eleman("lead-sonuc").scrollIntoView();
        }), dugme("Yeniden ara", () => { eleman("lead-sektor").value = x.sektor; eleman("lead-konum").value = x.konum; leadBaslat(); }));
        a.append(s);
        l.append(a);
    }
}

async function leadSonucu(numara, belirtec, bas) {
    for (let i = 0; i < 200; i++) {   // ~50 dk
        const is = await (await github("/runs/" + numara, belirtec)).json();
        if (is.status === "completed") {
            const liste = await (await github("/runs/" + numara + "/artifacts", belirtec)).json();
            const p = liste.artifacts.find(a => !a.expired && a.name === "ajans-lead");
            if (!p) throw new Error("Arama sonucu üretilemedi (" + is.conclusion + ").");
            return paketAc(await githubPaketi(await github("/artifacts/" + p.id + "/zip", belirtec, null, true)), null);
        }
        eleman("lead-bilgi").textContent = "Aranıyor (işletme keşfi, site ve iletişim doğrulama, analiz)… " + Math.round((Date.now() - bas) / 60000) + " dk";
        await new Promise(t => setTimeout(t, i < 4 ? 10000 : 15000));
    }
    throw new Error("Arama 50 dakikada bitmedi; GitHub Actions'ta 'Ajans Lead Hunter' çalıştırmasını kontrol edin.");
}

async function leadIs(istek, ilkMesaj) {
    if (githubIslemSuruyor) return null;
    githubKilit(true); eleman("lead-baslat").disabled = true; eleman("lead-hafiza").disabled = true;
    const bas = Date.now();
    try {
        const belirtec = githubBelirteci();
        const paket = await istekPaketi(istek, belirtec, null);
        const cevap = await github("/workflows/lead.yml/dispatches", belirtec, {ref: "main", inputs: {paket}});
        const numara = String((await cevap.json().catch(() => ({}))).workflow_run_id || "");
        if (!calistirmaKodu.test(numara)) throw new Error("Çalıştırma numarası alınamadı.");
        eleman("lead-bilgi").textContent = ilkMesaj;
        const v = await leadSonucu(numara, belirtec, bas);
        if (v.hata) throw new Error(v.hata);
        return v;
    } catch (hata) {
        eleman("lead-bilgi").textContent = hata.message || "İşlem tamamlanamadı.";
        return null;
    } finally {
        githubKilit(false); eleman("lead-baslat").disabled = false; eleman("lead-hafiza").disabled = false;
    }
}

async function leadBaslat() {
    if (githubIslemSuruyor) return;
    const sektor = eleman("lead-sektor").value.trim(), konum = eleman("lead-konum").value.trim();
    if (sektor.length < 2 || konum.length < 2) { eleman("lead-bilgi").textContent = "Sektör ve konumu yazın veya söyleyin."; return; }
    const hedef = Math.max(5, Math.min(30, parseInt(eleman("lead-hedef").value, 10) || 20));
    const istek = {kip: "lead", sektor: sektor.slice(0, 100), konum: konum.slice(0, 120), hedef};
    if (eleman("lead-yeniden").checked) istek.yeniden = true;
    const r = await leadIs(istek, "Arama başladı.");
    if (!r) return;
    await leadSakla(r);
    leadCiz(r); leadGecmisCiz();
    eleman("lead-bilgi").textContent = "Arama bitti: " + (LEAD_DURUM[r.durum] || r.durum) + ".";
    konus("Arama bitti. " + r.leadler.length + " işletme bulundu." + (r.en_iyi[0] ? " En güçlü aday: " + r.en_iyi[0].ad + "." : ""));
}

eleman("lead-baslat").addEventListener("click", leadBaslat);
eleman("lead-hafiza").addEventListener("click", async () => {
    const v = await leadIs({kip: "lead-gecmis"}, "Şifreli hafızadaki aramalar okunuyor…");
    if (!v) return;
    leadHafiza = Array.isArray(v.gecmis) ? v.gecmis.slice(0, 40) : [];
    eleman("lead-bilgi").textContent = "Şifreli hafızada " + leadHafiza.length + " arama bulundu.";
    leadGecmisCiz();
});
eleman("lead-mikrofon").addEventListener("click", () => {
    if (!tanima) { eleman("lead-bilgi").textContent = "Bu tarayıcı sesli girişi desteklemiyor; yazın."; return; }
    const k = new tanima(); k.lang = "tr-TR"; k.interimResults = false;
    k.onresult = o => {   // "diş kliniği, Kadıköy" → sektör, konum
        const metin = Array.from(o.results).map(x => x[0].transcript).join(" ").replace(/\s+(müşteri|lead)\s+(bul|ara)\s*$/i, "").trim();
        const [s, ...yer] = metin.split(/,|\s+(?:için|bölgesinde|semtinde|ilçesinde)\s+/);
        eleman("lead-sektor").value = s.trim();
        if (yer.length) eleman("lead-konum").value = yer.join(" ").trim();
        eleman("lead-bilgi").textContent = "Anlaşıldı. Başlat'a dokunun.";
    };
    k.onerror = o => { eleman("lead-bilgi").textContent = SES_HATA[o.error] || ("Ses hatası: " + o.error); };
    k.start(); eleman("lead-bilgi").textContent = "Dinliyorum… Örn. “diş kliniği, Kadıköy”";
});
eleman("oturum-kapat").addEventListener("click", () => {   // cihaz önbelleği silinir; kalıcı kopya şifreli hafızada kalır
    localStorage.removeItem(LEAD_DIZIN);
    indexedDB.deleteDatabase("ajans-lead");
    leadHafiza = []; eleman("lead-sonuc").replaceChildren(); leadGecmisCiz();
});
leadGecmisCiz();
