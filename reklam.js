"use strict";
// Reklam İstihbaratı ekranı: işletme adıyla (yazılı/sesli) araştırma başlatır, sonucu yalnızca bu cihazda açar ve saklar,
// önceki araştırmanın izini sonraki istekle gönderir (değişiklik karşılaştırması sunucuda yapılır). app.js'in ortak
// yardımcılarını (github, istekPaketi, paketAc, githubPaketi, tanima, konus) kullanır; yeni ağ hedefi eklemez.

const REKLAM_DIZIN = "ajans-reklam-dizin";
const REKLAM_SINIF = {gercek_bulgu: "Gerçek bulgu", tahmin: "Tahmin", oneri: "Öneri"};
const REKLAM_DURUM = {tamamlandi: "Tamamlandı", kismi: "Kısmi", eksik: "Eksik"};
const OZELLIK_ADLARI = {whatsapp: "WhatsApp", online_basvuru: "Online başvuru", fiyat: "Fiyat görünür", sanal_tur: "Sanal tur/video",
    yorum: "Yorum/sosyal kanıt", sss: "SSS", blog: "Blog/içerik", yapisal_veri: "Yapısal veri", meta_pixel: "Meta Pixel",
    google_olcum: "Google ölçüm", canli_destek: "Canlı destek"};
const GOOGLE_DURUM = {bulundu: "Reklam var", reklam_bulunamadi: "Reklam bulunamadı", erisilemedi: "Erişilemedi"};
let reklamSon = null;

function reklamSade(s) {
    return String(s || "").toLocaleLowerCase("tr").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i")
        .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}
function reklamDb(islem) {
    return new Promise((tamam, hata) => {
        const ac = indexedDB.open("ajans-reklam", 1);
        ac.onupgradeneeded = () => ac.result.createObjectStore("raporlar");
        ac.onerror = () => hata(ac.error);
        ac.onsuccess = () => {
            const tx = ac.result.transaction("raporlar", "readwrite");
            const istek = islem(tx.objectStore("raporlar"));
            tx.oncomplete = () => { ac.result.close(); tamam(istek?.result); };
            tx.onerror = () => { ac.result.close(); hata(tx.error); };
        };
    });
}
function reklamDizin() { try { return JSON.parse(localStorage.getItem(REKLAM_DIZIN) || "[]"); } catch { return []; } }
async function reklamSakla(r) {
    const anahtar = reklamSade(r.isletme.ad + " " + (r.isletme.konum || "")) + "@" + r.tarih;
    await reklamDb(s => s.put(r, anahtar));
    let d = reklamDizin().filter(x => x.anahtar !== anahtar);
    d.unshift({anahtar, grup: reklamSade(r.isletme.ad + " " + (r.isletme.konum || "")), isletme: r.isletme.ad, konum: r.isletme.konum || "",
        tarih: r.tarih, durum: r.durum, rakip: r.olcutler?.rakip || 0, iz: r.iz});
    const fazla = [];
    const sayac = {};
    d = d.filter(x => { sayac[x.grup] = (sayac[x.grup] || 0) + 1; if (sayac[x.grup] > 3 || d.indexOf(x) > 29) { fazla.push(x.anahtar); return false; } return true; });
    for (const a of fazla) await reklamDb(s => s.delete(a));
    localStorage.setItem(REKLAM_DIZIN, JSON.stringify(d));
}
function reklamOncekiIz(isletme, konum) {
    const grup = reklamSade(isletme + " " + (konum || ""));
    const iz = reklamDizin().find(x => x.grup === grup)?.iz;
    return iz && JSON.stringify(iz).length < 30000 ? iz : null;
}

function guvenliUrl(u) { return /^https?:\/\/[^\s]+$/i.test(String(u || "")) ? String(u) : null; }
function disBaglanti(metin, url) {
    const u = guvenliUrl(url);
    if (!u) return yazi("span", metin);
    const a = yazi("a", metin);
    a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer";
    return a;
}
function gorselEleman(veri, alt) {
    if (typeof veri !== "string" || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(veri)) return null;
    const i = document.createElement("img");
    i.src = veri; i.alt = alt; i.loading = "lazy"; i.decoding = "async";
    return i;
}
function etiket(metin, sinif) { return yazi("span", metin, "etiket " + (sinif || "")); }
function bolum(baslik, aciklama) {
    const b = document.createElement("section");
    b.className = "r-bolum";
    b.append(yazi("h2", baslik));
    if (aciklama) b.append(yazi("p", aciklama, "yardim"));
    return b;
}
function kanitBaglari(ids) {
    const s = document.createElement("span");
    s.className = "r-kanit";
    for (const id of (ids || []).slice(0, 6)) {
        const a = yazi("a", id);
        a.href = "#reklam"; a.dataset.kanit = id;
        a.addEventListener("click", o => { o.preventDefault(); document.getElementById("rk-" + id)?.scrollIntoView({behavior: "smooth", block: "center"}); });
        s.append(a);
    }
    return s;
}
function cubuk(etiketMetni, deger) {
    const d = document.createElement("div");
    d.className = "r-cubuk";
    const n = Number.isFinite(deger) ? Math.max(0, Math.min(100, deger)) : null;
    d.append(yazi("span", etiketMetni), Object.assign(document.createElement("i"), {style: "--d:" + (n ?? 0) + "%"}), yazi("b", n === null ? "–" : n + "/100"));
    d.setAttribute("role", "img"); d.setAttribute("aria-label", etiketMetni + " " + (n === null ? "ölçülemedi" : n + " / 100"));
    return d;
}
const OZ_DURUM = {var: ["✓", "r-var", "var"], yok: ["✗", "r-yok-h", "mevcut değil"], tespit_edilemedi: ["?", "r-bilinmez", "tespit edilemedi"],
    erisilemedi: ["–", "", "erişilemedi"]};
function ozellikDurumu(v, kod) {   // sunucunun dört durumlu sonucu: var / yok / tespit_edilemedi / erisilemedi
    const s = v.site || {};
    if (s.durum !== "tamamlandi") return {durum: "erisilemedi", izler: []};
    return (s.ozellikler || {})[kod] || {durum: "tespit_edilemedi", izler: [], neden: "bu sürümde ölçülmedi"};
}

function reklamCiz(r) {
    const kutu = eleman("reklam-sonuc");
    kutu.replaceChildren();
    if (!r) return;
    if (r.hata) { kutu.append(yazi("p", r.hata, "r-uyari")); return; }
    reklamSon = r;
    const ust = document.createElement("div");
    ust.className = "panel r-ust";
    ust.append(yazi("h2", r.isletme.ad + (r.isletme.konum ? " · " + r.isletme.konum : "")),
        etiket(REKLAM_DURUM[r.durum] || r.durum, "r-durum-" + r.durum),
        yazi("p", r.durum_aciklama || "", "yardim"),
        yazi("p", "Araştırma: " + new Date(r.tarih).toLocaleString("tr-TR") + " · keşif: " + (r.saglayicilar?.kesif || "?") + " · analiz: " +
            (r.saglayicilar?.analiz === "yok" ? "model yok (kural tabanlı)" : r.saglayicilar?.analiz) + " · " + (r.olcutler?.kanit || 0) + " kanıt", "yardim"));
    const lejant = document.createElement("p");
    lejant.className = "yardim";
    lejant.append(etiket("Gerçek bulgu", "gercek_bulgu"), " kaynak + erişim tarihi  ", etiket("Tahmin", "tahmin"), " gerekçeli çıkarım  ", etiket("Öneri", "oneri"), " ajans önerisi");
    ust.append(lejant);
    const islem = document.createElement("div");
    islem.className = "satir";
    islem.append(dugme("Teklif hazırla", reklamTeklif), dugme("Funnel / ürün üret", reklamUret), dugme("Teklif verisini indir (JSON)", reklamIndir));
    ust.append(islem);
    ust.append(yazi("p", r.hafiza === "kalici" ? "Şifreli kalıcı hafızaya kaydedildi (oturum kapansa da korunur)."
        : r.hafiza === "yok" ? "Kalıcı hafıza ayarlı değil: bu araştırma yalnızca bu cihazda." : "", "yardim"));
    kutu.append(ust);
    if (r.analiz?.ozet) { const b = bolum("Özet"); b.append(yazi("p", r.analiz.ozet)); kutu.append(b); }
    else kutu.append(yazi("p", "Model sentezi bu araştırmada yapılamadı; aşağıdaki fırsatlar ölçümlerden kural tabanlı üretildi.", "r-uyari"));

    const deg = r.degisiklikler;
    if (deg) {
        const b = bolum("Önceki araştırmaya göre değişiklikler", "Önceki: " + (deg.onceki_tarih ? new Date(deg.onceki_tarih).toLocaleString("tr-TR") : "?"));
        const ul = document.createElement("ul");
        for (const d of deg.degisiklik.slice(0, 40)) ul.append(yazi("li", d.metin));
        for (const f of (deg.yeni_firsat || []).slice(0, 8)) ul.append(yazi("li", "Yeni fırsat: " + f));
        if (!ul.children.length) ul.append(yazi("li", "Ölçülen alanlarda değişiklik yok."));
        b.append(ul); b.dataset.testid = "reklam-degisiklik"; kutu.append(b);
    }

    const k = bolum("Rakip karşılaştırması", "Mobil ekran görüntüsü, teknik SEO ve funnel puanı ölçümdür; puanlar karar desteğidir.");
    const izgara = document.createElement("div");
    izgara.className = "r-izgara";
    for (const v of r.varliklar) {
        const a = document.createElement("article");
        a.className = "r-kart" + (v.rol === "isletme" ? " r-isletme" : "");
        const g = gorselEleman(v.ekran, v.ad + " mobil ekran görüntüsü");
        if (g) a.append(g); else a.append(yazi("div", v.ekran_arsivlendi ? "Görsel arşivlendi (eski sürüm)" : v.web ? "Ekran görüntüsü yok" : "Web sitesi bulunamadı", "r-yok"));
        a.append(yazi("strong", v.ad), etiket(v.rol === "isletme" ? "İşletme" : "Rakip"));
        if (v.web) a.append(disBaglanti((v.web || "").replace(/^https?:\/\//, "").slice(0, 40), v.web));
        a.append(cubuk("SEO", v.site?.seo_puani), cubuk("Funnel", v.funnel?.puan));
        const gd = v.reklamlar?.google?.durum;
        a.append(yazi("p", "Google reklam: " + (GOOGLE_DURUM[gd] || "bakılmadı") + (v.reklamlar?.google?.adet_metni ? " (" + v.reklamlar.google.adet_metni + ")" : ""), "yardim"));
        if ((v.site?.fiyatlar || []).length) a.append(yazi("p", "Görünen fiyat: " + v.site.fiyatlar.slice(0, 3).join(", "), "yardim"));
        if (v.site?.durum === "erisilemedi") a.append(yazi("p", "Site okunamadı: " + (v.site.neden || ""), "r-uyari"));
        a.append(yazi("p", v.neden || "", "yardim"));
        izgara.append(a);
    }
    k.append(izgara);
    const tablo = document.createElement("table");
    tablo.className = "r-tablo";
    const bas = document.createElement("tr");
    bas.append(yazi("th", "Özellik"), ...r.varliklar.map(v => yazi("th", v.ad.slice(0, 18))));
    tablo.append(bas);
    for (const [kod, ad] of Object.entries(OZELLIK_ADLARI)) {
        const tr = document.createElement("tr");
        tr.append(yazi("th", ad));
        for (const v of r.varliklar) {
            const o = ozellikDurumu(v, kod), [simge, sinif, ad2] = OZ_DURUM[o.durum] || OZ_DURUM.tespit_edilemedi;
            const td = yazi("td", simge, sinif);
            td.title = ad2 + ((o.izler || []).length ? ": " + o.izler.map(x => x.yontem).join("; ") : o.neden ? ": " + o.neden : "");
            td.setAttribute("aria-label", ad + " — " + v.ad + ": " + td.title);
            tr.append(td);
        }
        tablo.append(tr);
    }
    const sar = document.createElement("div");
    sar.className = "r-tablo-sar"; sar.append(tablo); k.append(sar);
    k.append(yazi("p", "✓ var · ✗ mevcut değil (statik + tarayıcı taraması) · ? tespit edilemedi (doğrulanmalı, eksik sayılmaz) · – erişilemedi", "yardim r-lejant"));
    const isl = r.varliklar.find(v => v.rol === "isletme");
    if (isl?.site?.ozellikler) {   // işletme için tespit yöntemleri (yanlış negatifi elle denetlemek için)
        const dt = document.createElement("details");
        dt.dataset.testid = "reklam-tespit";
        dt.append(yazi("summary", isl.ad + ": özellikler nasıl tespit edildi?"));
        const ul = document.createElement("ul");
        for (const [kod, ad] of Object.entries(OZELLIK_ADLARI)) {
            const o = ozellikDurumu(isl, kod), li = yazi("li", "");
            li.append(yazi("b", ad + ": " + (OZ_DURUM[o.durum] || OZ_DURUM.tespit_edilemedi)[2]));
            for (const x of (o.izler || []).slice(0, 3)) { li.append(" · " + x.yontem + " (" + (x.kaynak === "dinamik" ? "tarayıcı" : "HTML") + ") "); if (guvenliUrl(x.adres)) li.append(disBaglanti("kaynak", x.adres)); }
            if (o.neden) li.append(" · " + o.neden);
            ul.append(li);
        }
        const dn = isl.site.dinamik;
        dt.append(ul, yazi("p", "Tarama: " + (isl.site.sayfalar || []).length + " sayfa statik HTML" + (dn ? ", " + dn.tamam + "/" + dn.toplam + " sayfa gerçek tarayıcıda (JS, iframe, ağ istekleri)" : ""), "yardim"));
        k.append(dt);
    }
    kutu.append(k);

    const f = bolum("Fırsat kartları", "Puan = ticari potansiyel %45 + uygulanabilirlik %30 + düşük maliyet %25 (tahmin). Bütçe/sonuç garantisi yoktur.");
    const fl = document.createElement("div");
    fl.className = "r-izgara";
    for (const x of r.analiz.firsatlar.slice(0, 14)) {
        const a = document.createElement("article");
        a.className = "r-firsat";
        a.append(yazi("b", String(x.puan), "r-puan"), yazi("strong", x.baslik), yazi("p", x.aciklama));
        if (x.model_yorumu) a.append(yazi("p", "Model yorumu: " + x.model_yorumu, "yardim"));
        if (x.guven !== undefined && x.guven < 1) a.append(yazi("p", "Güven: doğrulanmalı — özellik tespit edilemedi, puan yarı güvenle hesaplandı.", "r-uyari"));
        if (x.mevcut_ozellik) a.append(etiket("Mevcut özelliğin geliştirilmesi"));
        a.append(
            yazi("p", "Potansiyel " + x.potansiyel + "/5 · maliyet " + x.maliyet + "/5 · uygulanabilirlik " + x.uygulanabilirlik + "/5", "yardim"),
            etiket(REKLAM_SINIF[x.sinif] || x.sinif, x.sinif), etiket(x.kaynak === "model" ? "model" : "kural"), kanitBaglari(x.kanitlar));
        fl.append(a);
    }
    f.append(fl); kutu.append(f);

    if ((r.analiz.dogrulanmali || []).length) {
        const e = bolum("Doğrulanmalı (tespit edilemedi — eksik sayılmadı)", "Sitede JavaScript/iframe ile yüklenen içerik okunamadı. Görüşmede veya tarayıcıda elle kontrol edin.");
        const ul = document.createElement("ul");
        for (const x of r.analiz.dogrulanmali) { const li = yazi("li", ""); li.append(yazi("b", x.baslik + " — "), x.metin); ul.append(li); }
        e.dataset.testid = "reklam-dogrulanmali"; e.append(ul); kutu.append(e);
    }
    if (r.analiz.eksikler.length) {
        const e = bolum("Müşteri kazanımındaki eksikler (kanıtlı)");
        const ul = document.createElement("ul");
        for (const x of r.analiz.eksikler) { const li = yazi("li", ""); li.append(yazi("b", x.baslik + " — "), x.metin + " ", kanitBaglari(x.kanitlar)); ul.append(li); }
        e.append(ul); kutu.append(e);
    }

    const ar = bolum("Reklam arşivi", "Google Reklam Şeffaflık Merkezi kayıtları (Türkiye). Meta ve TikTok kütüphaneleri otomatik toplamaya izin vermez: elle kontrol bağlantıları aşağıda.");
    const ag = document.createElement("div");
    ag.className = "r-izgara r-reklamlar";
    let sayi = 0;
    for (const v of r.varliklar) {
        for (const x of (v.reklamlar?.google?.reklamlar || []).slice(0, 8)) {
            const a = document.createElement("article");
            const g = gorselEleman(x.gorsel, v.ad + " reklam görseli");
            if (g) a.append(g);
            a.append(yazi("strong", v.ad), yazi("p", x.bicim + " · " + (x.ilk || "?") + " → " + (x.son || "?") + (x.gun ? " · " + x.gun + " gün" : ""), "yardim"),
                yazi("p", x.reklamveren, "yardim"), disBaglanti("Kaynakta aç", x.kaynak));
            ag.append(a); sayi++;
        }
    }
    if (!sayi) ag.append(yazi("p", "Bu araştırmada Google reklamı bulunan işletme yok.", "yardim"));
    ar.append(ag);
    const elle = document.createElement("details");
    elle.append(yazi("summary", "Elle kontrol: Meta (Facebook/Instagram) ve TikTok reklam kütüphaneleri"));
    const ul = document.createElement("ul");
    for (const v of r.varliklar) for (const x of (v.reklamlar?.elle || []).filter(x => !x.kaynak.startsWith("Google"))) {
        const li = yazi("li", v.ad + " — "); li.append(disBaglanti(x.kaynak, x.baglanti)); ul.append(li);
    }
    elle.append(yazi("p", "Bu bağlantılar sizin tarayıcınızda açılır; sistem bu sitelerden veri toplamaz.", "yardim"), ul);
    ar.append(elle);
    const yt = r.varliklar.filter(v => v.reklamlar?.youtube?.durum === "bulundu");
    if (yt.length) {
        const d = document.createElement("ul");
        for (const v of yt) for (const x of v.reklamlar.youtube.videolar.slice(0, 3)) { const li = yazi("li", v.ad + ": "); li.append(disBaglanti(x.baslik + (x.yayin ? " (" + x.yayin + ")" : ""), x.url)); d.append(li); }
        ar.append(yazi("h3", "YouTube içerikleri"), d);
    }
    kutu.append(ar);

    const a2 = r.analiz;
    if (a2.reklam_metinleri?.length || a2.gorsel_konseptler?.length || a2.seo_stratejisi || a2.funnel_onerisi?.length) {
        const o = bolum("Özgün öneriler", "Rakiplerden farklılaşmak için üretildi; yayın ve harcama onayınız olmadan yapılmaz.");
        const g = document.createElement("div");
        g.className = "r-izgara";
        for (const x of a2.reklam_metinleri || []) {
            const a = document.createElement("article");
            a.append(etiket(x.kanal), yazi("strong", x.baslik), yazi("p", x.metin), yazi("p", "CTA: " + x.cta + " · Farklılaşma: " + x.farklilasma, "yardim"),
                dugme("Kopyala", () => navigator.clipboard?.writeText(x.baslik + "\n" + x.metin + "\n" + x.cta)));
            g.append(a);
        }
        for (const x of a2.gorsel_konseptler || []) { const a = document.createElement("article"); a.append(etiket("Görsel konsept · " + x.kanal), yazi("strong", x.ad), yazi("p", x.aciklama)); g.append(a); }
        o.append(g);
        if (a2.seo_stratejisi) {
            o.append(yazi("h3", "SEO stratejisi"), yazi("p", "Anahtar kelimeler: " + (a2.seo_stratejisi.anahtar_kelimeler || []).join(", ")));
            const l = document.createElement("ul");
            for (const x of [...(a2.seo_stratejisi.icerik_plani || []), ...(a2.seo_stratejisi.teknik || [])]) l.append(yazi("li", x));
            o.append(l);
        }
        if (a2.funnel_onerisi?.length) {
            o.append(yazi("h3", "Funnel önerisi"));
            const l = document.createElement("ol");
            for (const x of a2.funnel_onerisi) l.append(yazi("li", x.asama + ": " + x.hedef + " — " + (x.taktikler || []).join(", ") + " (ölçüt: " + x.olcut + ")"));
            o.append(l);
        }
        kutu.append(o);
    }

    const kb = bolum("Kaynaklar ve kanıtlar", "Her gerçek bulgu bir adrese ve erişim tarihine bağlıdır.");
    const kl = document.createElement("ol");
    kl.className = "r-kaynaklar";
    for (const x of r.kanitlar) {
        const li = document.createElement("li");
        li.id = "rk-" + x.id;
        li.append(yazi("b", x.id + " "), x.metin + " ", disBaglanti("kaynak", x.url), yazi("small", " · " + x.tarih + (x.not ? " · " + x.not : "")));
        kl.append(li);
    }
    kb.append(kl);
    const eu = document.createElement("ul");
    for (const x of r.erisim || []) eu.append(yazi("li", x.kaynak + ": " + (x.durum || "?") + (x.neden ? " — " + x.neden : "")));
    kb.append(yazi("h3", "Erişim durumu"), eu);
    kutu.append(kb);
}

let reklamHafiza = [];   // şifreli kalıcı hafızadaki kayıtlar (yalnızca bellekte; cihazda düz metin saklanmaz)
function reklamGecmisCiz() {
    const l = eleman("reklam-gecmis");
    l.replaceChildren();
    const yerel = reklamDizin();
    const anahtarlar = new Set(yerel.map(x => x.grup + "@" + x.tarih));
    const d = [...yerel.map(x => ({...x, yer: "cihaz"})),
        ...reklamHafiza.filter(x => !anahtarlar.has(reklamSade(x.isletme + " " + (x.konum || "")) + "@" + x.tarih)).map(x => ({...x, yer: "hafiza"}))]
        .sort((a, b) => String(b.tarih).localeCompare(String(a.tarih)));
    if (!d.length) { l.append(yazi("p", "Henüz kayıtlı araştırma yok. Önceki araştırmalar için “Şifreli hafızadan yükle”ye dokunun.", "yardim")); return; }
    for (const x of d) {
        const a = document.createElement("article");
        a.append(yazi("strong", x.isletme + (x.konum ? " · " + x.konum : "")),
            yazi("p", new Date(x.tarih).toLocaleString("tr-TR") + " · " + (REKLAM_DURUM[x.durum] || x.durum) + " · " + x.rakip + " rakip"),
            etiket(x.yer === "cihaz" ? "bu cihazda" : "şifreli hafızada"));
        const s = document.createElement("div");
        s.className = "satir";
        s.append(dugme("Aç", async () => {
                if (x.yer === "cihaz") reklamCiz(await reklamDb(st => st.get(x.anahtar)));
                else { const r = await reklamIs({kip: "reklam-ac", kimlik: x.kimlik, tarih: x.tarih}, "Kayıt şifreli hafızadan açılıyor…"); if (r) { await reklamSakla(r); reklamCiz(r); reklamGecmisCiz(); } }
                eleman("reklam-sonuc").scrollIntoView(); }),
            dugme("Yeniden araştır", () => { eleman("reklam-isletme").value = x.isletme; eleman("reklam-konum").value = x.konum; reklamBaslat(); }),
            ...(x.yer === "cihaz" ? [dugme("Cihazdan sil", async () => { await reklamDb(st => st.delete(x.anahtar)); localStorage.setItem(REKLAM_DIZIN, JSON.stringify(reklamDizin().filter(y => y.anahtar !== x.anahtar))); reklamGecmisCiz(); })] : []));
        a.append(s);
        l.append(a);
    }
}

async function reklamSonucu(numara, belirtec, bas) {
    for (let i = 0; i < 170; i++) {   // ~40 dk
        const is = await (await github("/runs/" + numara, belirtec)).json();
        if (is.status === "completed") {
            const liste = await (await github("/runs/" + numara + "/artifacts", belirtec)).json();
            const p = liste.artifacts.find(a => !a.expired && a.name === "ajans-reklam");
            if (!p) throw new Error("Araştırma sonucu üretilemedi (" + is.conclusion + ").");
            return paketAc(await githubPaketi(await github("/artifacts/" + p.id + "/zip", belirtec, null, true)), null);
        }
        eleman("reklam-bilgi").textContent = "Araştırılıyor (rakip keşfi, siteler, reklam kütüphaneleri, analiz)… " + Math.round((Date.now() - bas) / 60000) + " dk";
        await new Promise(t => setTimeout(t, i < 4 ? 10000 : 15000));
    }
    throw new Error("Araştırma 40 dakikada bitmedi; GitHub Actions'ta 'Ajans Reklam İstihbaratı' çalıştırmasını kontrol edin.");
}

async function reklamIs(istek, ilkMesaj) {   // reklam.yml: araştırma / geçmiş / kayıt açma (sonuç yalnızca bu cihaza şifreli)
    if (githubIslemSuruyor) return null;
    githubKilit(true); eleman("reklam-baslat").disabled = true; eleman("reklam-hafiza").disabled = true;
    const bas = Date.now();
    try {
        const belirtec = githubBelirteci();
        const paket = await istekPaketi(istek, belirtec, null);
        const cevap = await github("/workflows/reklam.yml/dispatches", belirtec, {ref: "main", inputs: {paket}});
        const numara = String((await cevap.json().catch(() => ({}))).workflow_run_id || "");
        if (!calistirmaKodu.test(numara)) throw new Error("Çalıştırma numarası alınamadı.");
        eleman("reklam-bilgi").textContent = ilkMesaj;
        const v = await reklamSonucu(numara, belirtec, bas);
        if (v.hata) throw new Error(v.hata);
        return v;
    } catch (hata) {
        eleman("reklam-bilgi").textContent = hata.message || "İşlem tamamlanamadı.";
        return null;
    } finally {
        githubKilit(false); eleman("reklam-baslat").disabled = false; eleman("reklam-hafiza").disabled = false;
    }
}

async function reklamHafizadanYukle() {
    const v = await reklamIs({kip: "reklam-gecmis"}, "Şifreli hafızadaki araştırmalar okunuyor…");
    if (!v) return;
    reklamHafiza = Array.isArray(v.gecmis) ? v.gecmis.slice(0, 60) : [];
    eleman("reklam-bilgi").textContent = "Şifreli hafızada " + reklamHafiza.length + " araştırma bulundu.";
    reklamGecmisCiz();
}

async function reklamBaslat() {
    if (githubIslemSuruyor) return;
    const isletme = eleman("reklam-isletme").value.trim();
    if (isletme.length < 2) { eleman("reklam-bilgi").textContent = "İşletme adını yazın veya söyleyin."; eleman("reklam-isletme").focus(); return; }
    const konum = eleman("reklam-konum").value.trim(), sektor = eleman("reklam-sektor").value.trim(), web = eleman("reklam-web").value.trim();
    if (web && !/^https?:\/\/\S+$/i.test(web)) { eleman("reklam-bilgi").textContent = "Web adresi https:// ile başlamalı."; return; }
    const istek = {kip: "reklam", isletme: isletme.slice(0, 160), sektor: sektor.slice(0, 100), konum: konum.slice(0, 120), web: web.slice(0, 300),
        gorsel: eleman("reklam-gorsel").checked};
    const onceki = reklamOncekiIz(isletme, konum);
    if (onceki) istek.onceki_iz = onceki;
    if (onceki && JSON.stringify(onceki).length > 30000) delete istek.onceki_iz;   // sunucu hafızadaki izi zaten kullanır
    const bas = Date.now();
    const r = await reklamIs(istek, "Araştırma başladı" + (onceki ? " (önceki araştırmayla karşılaştırılacak)." : "."));
    if (!r) return;
    await reklamSakla(r);
    reklamCiz(r); reklamGecmisCiz();
    const ilk = r.analiz.firsatlar[0];
    eleman("reklam-bilgi").textContent = "Araştırma " + Math.round((Date.now() - bas) / 60000) + " dakikada bitti: " + (REKLAM_DURUM[r.durum] || r.durum) + ".";
    konus("Araştırma bitti. " + r.olcutler.rakip + " rakip incelendi." + (ilk ? " En yüksek puanlı fırsat: " + ilk.baslik + "." : ""));
}

function reklamOzetMetni(r) {
    const t = r.teklif_girdisi;
    return ["İşletme: " + r.isletme.ad + (r.isletme.konum ? " (" + r.isletme.konum + ")" : ""),
        "Kanıtlı eksikler: " + t.eksikler.map(e => e.baslik).join("; "),
        "Öncelikli fırsatlar: " + t.firsatlar.slice(0, 5).map(f => f.baslik + " [" + f.puan + "]").join("; "),
        "Önerilen hizmet kodları: " + t.onerilen_hizmetler.map(h => h.kod).join(", "),
        "Kaynak: reklam istihbaratı " + t.kaynak_arastirma].join("\n");
}
function reklamTeklif() {
    if (!reklamSon) return;
    eleman("metin").value = ("Teklifini hazırla. Reklam istihbaratı bulgularına dayan:\n" + reklamOzetMetni(reklamSon)).slice(0, 12000);
    eleman("metin").dispatchEvent(new Event("input"));
    gezin("yeni");
}
function reklamUret() {
    if (!reklamSon) return;
    const fun = (reklamSon.analiz.funnel_onerisi || []).map(x => x.asama + ": " + x.hedef).join("; ");
    eleman("uretim-talep").value = ("Rakiplerden farklılaşan dönüşüm odaklı açılış sayfası ve funnel. " + reklamOzetMetni(reklamSon) + (fun ? "\nFunnel: " + fun : "")).slice(0, 1500);
    gezin("urun-uret");
}
function reklamIndir() {
    if (!reklamSon) return;
    const b = new Blob([JSON.stringify(reklamSon.teklif_girdisi, null, 1)], {type: "application/json"});
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = "teklif-girdisi-" + reklamSade(reklamSon.isletme.ad) + ".json";
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

eleman("reklam-baslat").addEventListener("click", reklamBaslat);
eleman("reklam-hafiza").addEventListener("click", reklamHafizadanYukle);
eleman("reklam-mikrofon").addEventListener("click", () => {
    if (!tanima) { eleman("reklam-bilgi").textContent = "Bu tarayıcı sesli girişi desteklemiyor; adı yazın."; eleman("reklam-isletme").focus(); return; }
    const k = new tanima(); k.lang = "tr-TR"; k.interimResults = true; let kesin = "";
    k.onresult = o => {
        let ara = "";
        for (let i = o.resultIndex; i < o.results.length; i++) { if (o.results[i].isFinal) kesin += o.results[i][0].transcript + " "; else ara += o.results[i][0].transcript; }
        // JS'de \b Türkçe harflerde (ı, ş) çalışmaz: komut sözcükleri boşlukla ayrılarak sondan atılır
        const metin = (kesin + ara).replace(/\s+(için\s+)?(reklam\s+|rakip\s+)?(istihbaratı|istihbarat|araştırması|araştırma|araştır|analizi|analiz et)(\s.*)?$/i, "").trim();
        const [ad, ...yer] = metin.split(",");
        eleman("reklam-isletme").value = ad.trim();
        if (yer.length) eleman("reklam-konum").value = yer.join(",").trim();
    };
    k.onerror = o => { eleman("reklam-bilgi").textContent = SES_HATA[o.error] || ("Ses hatası: " + o.error); };
    k.onend = () => { if (eleman("reklam-isletme").value.trim().length >= 2) eleman("reklam-bilgi").textContent = "Anlaşıldı: " + eleman("reklam-isletme").value + ". Başlat'a dokunun."; };
    k.start(); eleman("reklam-bilgi").textContent = "Dinliyorum… Örn. “Santral Kız Öğrenci Yurdu, Alibeyköy”";
});
eleman("oturum-kapat").addEventListener("click", () => {   // cihaz önbelleği silinir; kalıcı kopya şifreli hafızada kalır
    localStorage.removeItem(REKLAM_DIZIN);
    indexedDB.deleteDatabase("ajans-reklam");
    reklamSon = null; reklamHafiza = []; eleman("reklam-sonuc").replaceChildren(); reklamGecmisCiz();
});
reklamGecmisCiz();
