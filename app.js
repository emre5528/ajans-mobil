"use strict";
const eleman = id => document.getElementById(id);
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", {fatal: true});
const cerceve = eleman("cerceve");
const paketSiniri = 10 * 1024 * 1024;
const zipSiniri = paketSiniri + 1024 * 1024;
const githubHavuzu = "https://api.github.com/repos/emre5528/AI-Dijital-Ajans/actions";
const calistirmaKodu = /^[1-9][0-9]{0,19}$/;
let githubIslemSuruyor = false;
const durumlar = {
    olusturuldu: "Oluşturuldu", sirada: "Sırada", calisiyor: "Çalışıyor",
    tamamlandi: "Tamamlandı", basarisiz: "Başarısız", kismen_tamamlandi: "Kısmen tamamlandı",
    bekliyor: "Bekliyor", atlandi: "Atlandı", claude_bekliyor: "Uzman bekliyor",
    devam_ediyor: "Devam ediyor", yeni: "Yeni"
};

function parola() {
    const deger = eleman("parola").value;
    if (!deger) return null;                      // parolasız cihaz kipi
    if (deger.length < 32 || !crypto.subtle) {
        throw new Error("HTTPS ve en az 32 karakterli mobil paket parolası gerekli.");
    }
    return deger;
}

async function anahtar(deger, salt) {
    const kaynak = await crypto.subtle.importKey("raw", encoder.encode(deger), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
        {name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256"},
        kaynak, {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]
    );
}

async function istekSifrele(istek, deger) {
    const tuz = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sifreli = new Uint8Array(await crypto.subtle.encrypt(
        {name: "AES-GCM", iv, additionalData: encoder.encode("ajans-talep-v1")},
        await anahtar(deger, tuz), encoder.encode(JSON.stringify(istek))
    ));
    const paket = new Uint8Array(29 + sifreli.length);
    paket[0] = 1;
    paket.set(tuz, 1);
    paket.set(iv, 17);
    paket.set(sifreli, 29);
    return btoa(Array.from(paket, bayt => String.fromCharCode(bayt)).join(""))
        .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function paketAc(paket, deger) {
    if (v2Mi(paket)) return zarfAc(paket);          // parolasız cihaz paketi
    if (!deger) throw new Error("Bu eski paket mobil paket parolası ister (Ayarlar → Eski paketler).");
    if (paket.length < 45 || paket[0] !== 1) throw new Error("Paket biçimi geçersiz.");
    const sonuc = await crypto.subtle.decrypt(
        {name: "AES-GCM", iv: paket.slice(17, 29), additionalData: encoder.encode("ajans-sunum-v1")},
        await anahtar(deger, paket.slice(1, 17)), paket.slice(29)
    );
    return JSON.parse(decoder.decode(sonuc));
}


// ---------------------------------------------------------------- Cihaz oturumu (parolasız, zarf v2)
// GitHub belirteci, dışa aktarılamayan bir AES-GCM anahtarıyla şifrelenip IndexedDB'de saklanır.
// Cihazın ECDH P-256 özel anahtarı dışa aktarılamaz; sonuçlar yalnızca bu cihazda açılır.
const TUZ = encoder.encode("ajans-cihaz-v2-tuz");
const GOREV_AMAC = encoder.encode("ajans-gorev-v2");
const SONUC_AMAC = encoder.encode("ajans-sonuc-v2");
const b64u = baytlar => btoa(Array.from(new Uint8Array(baytlar), b => String.fromCharCode(b)).join(""))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const b64uCoz = metin => {
    if (!/^[A-Za-z0-9_-]+$/.test(metin)) throw new Error("Paket biçimi geçersiz.");
    const s = atob(metin.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((metin.length + 3) % 4));
    return Uint8Array.from(s, c => c.charCodeAt(0));
};
const birlestir = (...parcalar) => {
    const sonuc = new Uint8Array(parcalar.reduce((t, p) => t + p.length, 0));
    let i = 0;
    for (const p of parcalar) { sonuc.set(p, i); i += p.length; }
    return sonuc;
};

function depo(islem) {
    return new Promise((tamam, hata) => {
        const ac = indexedDB.open("ajans-cihaz", 1);
        ac.onupgradeneeded = () => ac.result.createObjectStore("oturum");
        ac.onerror = () => hata(new Error("Cihaz deposu açılamadı (özel tarama kapalı olmalı)."));
        ac.onsuccess = () => {
            const tx = ac.result.transaction("oturum", "readwrite");
            const s = tx.objectStore("oturum");
            const r = islem(s);
            tx.oncomplete = () => { ac.result.close(); tamam(r?.result); };
            tx.onerror = () => { ac.result.close(); hata(new Error("Cihaz deposu yazılamadı.")); };
        };
    });
}
const depoAl = ad => depo(s => s.get(ad));
const depoYaz = (ad, deger) => depo(s => s.put(deger, ad));

async function cihazAnahtari() {
    let cift = await depoAl("cihaz");
    if (!cift) {
        cift = await crypto.subtle.generateKey({name: "ECDH", namedCurve: "P-256"}, false, ["deriveBits"]);
        await depoYaz("cihaz", cift);
    }
    return {cift, ham: new Uint8Array(await crypto.subtle.exportKey("raw", cift.publicKey))};
}

async function belirtecKaydet(belirtec) {
    if (!/^github_pat_[A-Za-z0-9_]{20,}$/.test(belirtec)) throw new Error("Fine-grained GitHub belirteci (github_pat_…) girin.");
    const anahtar = await crypto.subtle.generateKey({name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sifreli = await crypto.subtle.encrypt({name: "AES-GCM", iv}, anahtar, encoder.encode(belirtec));
    await depoYaz("belirtec", {anahtar, iv, sifreli});
}

async function kayitliBelirtec() {
    const k = await depoAl("belirtec").catch(() => null);
    if (!k) return "";
    try {
        return decoder.decode(await crypto.subtle.decrypt({name: "AES-GCM", iv: k.iv}, k.anahtar, k.sifreli));
    } catch { return ""; }
}

async function oturumKapat() {
    await new Promise(tamam => { const r = indexedDB.deleteDatabase("ajans-cihaz"); r.onsuccess = r.onerror = r.onblocked = () => tamam(); });
}

async function ortakAnahtar(gizli, karsiHam, e, aliciHam, amac) {
    const karsi = await crypto.subtle.importKey("raw", karsiHam, {name: "ECDH", namedCurve: "P-256"}, false, []);
    const bitler = await crypto.subtle.deriveBits({name: "ECDH", public: karsi}, gizli, 256);
    const kaynak = await crypto.subtle.importKey("raw", bitler, "HKDF", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({name: "HKDF", hash: "SHA-256", salt: TUZ, info: birlestir(amac, e, aliciHam)},
        kaynak, {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
}

async function zarfSifrele(veri, sunucuHam) {
    const {ham: cihazHam} = await cihazAnahtari();
    const gecici = await crypto.subtle.generateKey({name: "ECDH", namedCurve: "P-256"}, false, ["deriveBits"]);
    const e = new Uint8Array(await crypto.subtle.exportKey("raw", gecici.publicKey));
    const anahtar = await ortakAnahtar(gecici.privateKey, sunucuHam, e, sunucuHam, GOREV_AMAC);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = await crypto.subtle.encrypt({name: "AES-GCM", iv, additionalData: GOREV_AMAC}, anahtar,
        encoder.encode(JSON.stringify(veri)));
    return b64u(encoder.encode(JSON.stringify({v: 2, e: b64u(e), iv: b64u(iv), c: b64u(c), d: b64u(cihazHam)})));
}

async function zarfAc(baytlar) {
    const zarf = JSON.parse(decoder.decode(b64uCoz(decoder.decode(baytlar).trim())));
    if (zarf?.v !== 2) throw new Error("Paket biçimi geçersiz.");
    const {cift, ham} = await cihazAnahtari();
    const e = b64uCoz(zarf.e);
    const anahtar = await ortakAnahtar(cift.privateKey, e, e, ham, SONUC_AMAC);
    const duz = await crypto.subtle.decrypt({name: "AES-GCM", iv: b64uCoz(zarf.iv), additionalData: SONUC_AMAC},
        anahtar, b64uCoz(zarf.c));
    return JSON.parse(decoder.decode(duz));
}

const v2Mi = baytlar => baytlar.length > 20 && baytlar[0] !== 1 && /^[A-Za-z0-9_-]/.test(String.fromCharCode(baytlar[0]));

async function zipPaketiOku(baytlar) {
    const hata = () => new Error("ZIP geçersiz. Yalnızca Ajans Mobil çalıştırmasının özgün ZIP çıktısını seçin.");
    const gorunum = new DataView(baytlar.buffer, baytlar.byteOffset, baytlar.byteLength);
    const u16 = konum => gorunum.getUint16(konum, true);
    const u32 = konum => gorunum.getUint32(konum, true);
    let son = baytlar.length - 22;
    const enErken = Math.max(0, son - 65535);
    while (son >= enErken && (u32(son) !== 0x06054b50 || son + 22 + u16(son + 20) !== baytlar.length)) son--;
    if (son < enErken || u16(son + 4) || u16(son + 6) || u16(son + 8) !== 1 || u16(son + 10) !== 1) throw hata();

    const merkezBoyut = u32(son + 12);
    const merkez = u32(son + 16);
    if (merkezBoyut < 46 || merkez + merkezBoyut !== son || u32(merkez) !== 0x02014b50) throw hata();
    const bayrak = u16(merkez + 8);
    const yontem = u16(merkez + 10);
    const sikisik = u32(merkez + 20);
    const boyut = u32(merkez + 24);
    const adBoyutu = u16(merkez + 28);
    const yerel = u32(merkez + 42);
    if (bayrak & ~0x080e || ![0, 8].includes(yontem) || u16(merkez + 34) ||
        boyut < 1 || boyut > paketSiniri || sikisik < 1 || sikisik > zipSiniri ||
        46 + adBoyutu + u16(merkez + 30) + u16(merkez + 32) !== merkezBoyut ||
        yerel + 30 > merkez || u32(yerel) !== 0x04034b50) throw hata();

    const ad = decoder.decode(baytlar.subarray(merkez + 46, merkez + 46 + adBoyutu));
    if (!["ajans-sunum.ajans", "ajans-durum.ajans", "ajans-prova.ajans", "ajans-anahtar.txt", "ajans-gorusme.ajans", "ajans-reklam.ajans", "ajans-lead.ajans", "ajans-arastirma.ajans", "sonuc.json", "uygulama-durum.json", "gorev-durum.json", "uygulama-onizleme.json"].includes(ad) ||
        u16(yerel + 6) !== bayrak || u16(yerel + 8) !== yontem ||
        u16(yerel + 26) !== adBoyutu || yerel + 30 + adBoyutu > merkez ||
        decoder.decode(baytlar.subarray(yerel + 30, yerel + 30 + adBoyutu)) !== ad) throw hata();
    const baslangic = yerel + 30 + adBoyutu + u16(yerel + 28);
    if (baslangic + sikisik > merkez) throw hata();

    const akimBaytlari = baytlar.subarray(baslangic, baslangic + sikisik);
    if (yontem === 0) {
        if (boyut !== sikisik) throw hata();
        return akimBaytlari;
    }

    let acici;
    try {
        acici = new DecompressionStream("deflate-raw");
    } catch {
        throw new Error("Bu tarayıcı ZIP açamıyor. Dosyalar uygulamasında ZIP’i açın ve .ajans dosyasını seçin.");
    }
    const okuyucu = new Blob([akimBaytlari]).stream().pipeThrough(acici).getReader();
    const acilmis = new Uint8Array(boyut);
    let yazilan = 0;
    try {
        while (true) {
            const {done, value} = await okuyucu.read();
            if (done) break;
            if (yazilan + value.length > boyut) throw hata();
            acilmis.set(value, yazilan);
            yazilan += value.length;
        }
    } catch {
        await okuyucu.cancel().catch(() => {});
        throw hata();
    }
    if (yazilan !== boyut) throw hata();
    return acilmis;
}

async function dosyaOku(dosya) {
    if (!dosya || dosya.size > zipSiniri) throw new Error("Ajans Mobil ZIP çıktısını veya 10 MB’a kadar bir .ajans dosyasını seçin.");
    const baytlar = new Uint8Array(await dosya.arrayBuffer());
    if (baytlar[0] === 0x50 && baytlar[1] === 0x4b) return zipPaketiOku(baytlar);
    if (baytlar.length > paketSiniri) throw new Error(".ajans dosyası 10 MB sınırını aşıyor.");
    return baytlar;
}

const gorunum = {musteriler: [], gorevler: [], firsatlar: [], yuklendi: false};
let talimatKipi = "yeni-gorev";
const taslaklar = new Map();

function ekran(ad) {
    const hedef = document.querySelector(`[data-ekran="${ad}"]`);
    if (!hedef) return;
    for (const sayfa of document.querySelectorAll("[data-ekran]")) sayfa.hidden = sayfa !== hedef;
    const form = eleman("talep");
    form.hidden = !hedef.hasAttribute("data-talimat");
    if (!form.hidden) {
        const kip = ad === "musteri-bul" ? ad : "yeni-gorev";
        if (kip !== talimatKipi) {
            taslaklar.set(talimatKipi, eleman("metin").value);
            talimatKipi = kip;
            eleman("metin").value = taslaklar.get(kip) || "";
            eleman("metin").dispatchEvent(new Event("input"));
        }
        const hero = hedef.querySelector(".hero");
        if (hero) hero.after(form); else hedef.append(form);
    }
    for (const link of document.querySelectorAll(".alt a")) {
        if (link.hash === "#" + ad || ad === "musteri" && link.hash === "#musteriler")
            link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    }
    document.title = (hedef.querySelector("h1")?.textContent || "Ajans paneli") + " · Ajans Mobil";
    window.scrollTo(0, 0);
}

function gezin(ad) {
    if (location.hash === "#" + ad) rota();
    else location.hash = ad;
}

function rota() {
    const hash = location.hash.slice(1);
    if (/^teslimat\/[1-9][0-9]{0,19}$/.test(hash)) {
        ekran("ozel-teslim");
        ozelTeslimAc(hash.split("/")[1]);
    } else if (/^musteri\/IS-[0-9]{4,}$/.test(hash)) {
        musteriGoster(hash.split("/")[1]);
        ekran("musteri");
    } else if (hash.startsWith("calistirma=")) {
        const kod = new URLSearchParams(hash).get("calistirma");
        if (kod && calistirmaKodu.test(kod)) eleman("calistirma").value = kod;
        eleman("teknik").open = true;
        ekran("ayarlar");
    } else {
        ekran(["ana", "yeni", "musteri-bul", "musteriler", "devam-eden", "tamamlanan", "firsatlar", "raporlar", "sunum", "ayarlar", "teslimatlar", "urun-uret", "gorusme", "reklam", "lead", "arastirma"].includes(hash) ? hash : "ana");
        if (hash === "teslimatlar") { teslimatlariYukle(); ozelTeslimatlar(); }
        if (hash === "urun-uret") uretimGecmisi();
        if (hash === "reklam" && typeof reklamGecmisCiz === "function") reklamGecmisCiz();
        if (hash === "lead" && typeof leadGecmisCiz === "function") leadGecmisCiz();
    }
}

function yazi(tur, metin, sinif) {
    const e = document.createElement(tur);
    e.textContent = metin;
    if (sinif) e.className = sinif;
    return e;
}

function dugme(ad, islem) {
    const e = yazi("button", ad, "ikincil");
    e.type = "button";
    e.addEventListener("click", islem);
    return e;
}

function satir(ana, ek) {
    const e = document.createElement("article");
    e.append(yazi("strong", ana), yazi("p", ek));
    return e;
}

function durumuYaz(durum) {
    return durumlar[durum] || durum || "Durum yok";
}

function gorevSatiri(g, proje = false) {
    const e = satir(g.isletme || g.id, [g.id, durumuYaz(g.durum), g.guncelleme?.slice(0, 10)].filter(Boolean).join(" · "));
    if (Array.isArray(g.asamalar) && g.asamalar.length) {
        const ayrinti = document.createElement("details");
        ayrinti.append(yazi("summary", "Aşamalar"));
        const liste = document.createElement("ul");
        for (const a of g.asamalar) liste.append(yazi("li", `${a.ad} · ${durumuYaz(a.durum)}`));
        ayrinti.append(liste);
        e.append(ayrinti);
    }
    if (proje && /^IS-[0-9]{4,}$/.test(g.kod)) {
        e.append(dugme("Müşteri dosyasını aç", () => gezin("musteri/" + g.kod)));
    } else if (!g.kod && g.asamalar?.some(a => a.ad === "genel-arastirma") && /^AJ-[0-9]{8}-[0-9]{3,}$/.test(g.id)) {
        e.append(dugme("Araştırmayı aç", () => githubAkisi("musteri-dosyasi", {genel: g.id})));
    } else if (/^AJ-[0-9]{8}-[0-9]{3,}$/.test(g.id)) {
        e.append(dugme("Sürdür", () => {
            gezin("devam-eden");
            eleman("devam-alani").open = true;
            eleman("gorev").value = g.id;
            requestAnimationFrame(() => eleman("gorev").focus());
        }));
    }
    return e;
}

function listele(id, elemanlar, bos) {
    eleman(id).replaceChildren(...(elemanlar.length ? elemanlar : [yazi("p", gorunum.yuklendi ? bos :
        "Kayıtları açmak için güvenli bağlantıyı girin ve Yenile’yi seçin.", "panel")]));
}

function panoGuncelle(paket) {
    if (!Array.isArray(paket.gorevler) && !Array.isArray(paket.musteriler)) return;
    const gorevler = Array.isArray(paket.gorevler) ? paket.gorevler : [];
    if (Array.isArray(paket.musteriler)) {
        gorunum.musteriler = paket.musteriler;
        gorunum.gorevler = gorevler;
    } else {
        const yeni = new Set(gorevler.map(g => g.id));
        gorunum.gorevler = [...gorevler, ...gorunum.gorevler.filter(g => !yeni.has(g.id))];
        for (const g of gorevler) {
            if (g.kod && !gorunum.musteriler.some(m => m.kod === g.kod))
                gorunum.musteriler.push({kod: g.kod, ad: g.isletme || g.kod});
        }
    }
    if (Array.isArray(paket.firsatlar)) {
        const kimlikler = new Set(paket.firsatlar.map(f => f.id));
        gorunum.firsatlar = Array.isArray(paket.musteriler) ? paket.firsatlar :
            [...paket.firsatlar, ...gorunum.firsatlar.filter(f => !kimlikler.has(f.id))];
    }
    gorunum.yuklendi = true;
    panoCiz();
    const musteriRotasi = /^#musteri\/(IS-[0-9]{4,})$/.exec(location.hash);
    if (musteriRotasi) musteriGoster(musteriRotasi[1]);
}

function panoCiz() {
    const acik = gorunum.gorevler.filter(g => !["tamamlandi","basarisiz"].includes(g.durum));
    const proje = gorunum.gorevler.filter(g => g.asamalar?.some(a => a.ad === "rapor" && a.durum === "tamamlandi"));
    listele("musteriler", gorunum.musteriler.filter(m => /^IS-[0-9]{4,}$/.test(m.kod)).map(m => {
        const e = satir(m.ad || m.kod, [m.kod, m.sektor, m.guncelleme?.slice(0, 10)].filter(Boolean).join(" · "));
        e.append(dugme("Dosyayı aç", () => gezin("musteri/" + m.kod)));
        return e;
    }), "Henüz müşteri kaydı bulunamadı.");
    listele("acik-isler", acik.map(g => gorevSatiri(g)), "Devam eden iş yok.");
    listele("biten-isler", proje.map(g => gorevSatiri(g, true)), "Tamamlanan sunum bulunamadı.");
    listele("firsatlar", gorunum.firsatlar.map(f => {
        const e = satir([f.sektor, f.konum].filter(Boolean).join(" · "), f.id + " · " + f.aday_sayisi + " aday");
        if (/^AJ-[0-9]{8}-[0-9]{3,}$/.test(f.id)) e.append(dugme("Araştırmayı aç", () => githubAkisi("musteri-dosyasi", {genel:f.id})));
        return e;
    }), "Henüz kayıtlı satış araştırması yok.");
    listele("raporlar", gorunum.yuklendi ? [
        ["Müşteriler", gorunum.musteriler.length], ["Listelenen görevler", gorunum.gorevler.length],
        ["Devam eden işler", acik.length], ["Sunumu hazır görevler", proje.length],
    ].map(([ad, sayi]) => {
        const e = yazi("article", "", "kart");
        e.append(yazi("span", ad), yazi("h2", String(sayi)));
        return e;
    }) : [], "Rapor bulunamadı.");
}

function musteriGoster(kod) {
    const m = gorunum.musteriler.find(x => x.kod === kod);
    const ana = eleman("musteri-icerik");
    eleman("musteri-baslik").textContent = m?.ad || "Müşteri dosyası";
    const bilgi = satir(kod, [m?.sektor, m?.guncelleme?.slice(0, 10)].filter(Boolean).join(" · "));
    bilgi.className = "panel";
    bilgi.append(dugme("Sunum ve demoları aç", () => githubAkisi("musteri-dosyasi", {musteri: kod})));
    const baslik = yazi("h2", "Görev geçmişi");
    const gecmis = document.createElement("div");
    gecmis.className = "liste";
    const gorevler = gorunum.gorevler.filter(g => g.kod === kod);
    gecmis.append(...(gorevler.length ? gorevler.map(g => gorevSatiri(g)) : [yazi("p", "Listelenen görev yok.")]));
    const projeler = yazi("div", "", "liste");
    const turler = {web_sitesi: "Web sitesi", yonetim_paneli: "Yönetim paneli", ai_asistan: "Yapay zekâ asistanı"};
    for (const p of m?.projeler || []) {
        const e = satir(turler[p.tur] || "Demo", `v${p.surum} · ${p.tarih?.slice(0, 10) || ""}`);
        if (Number.isSafeInteger(p.id) && p.id > 0)
            e.append(dugme("Projeyi görüntüle", () => githubAkisi("musteri-dosyasi", {musteri: kod, proje: p.id})));
        projeler.append(e);
    }
    if (!projeler.children.length) projeler.append(yazi("p", "Listelenen demo sürümü yok."));
    ana.replaceChildren(bilgi, yazi("h2", "Projeler"), projeler, baslik, gecmis);
}

function goster(paket) {
    panoGuncelle(paket);
    if (!paket.sunum) return;
    gezin("sunum");
    const sayfalar = [{ad: "Sunum", html: paket.sunum}, ...paket.demolar];
    const dugmeler = eleman("sayfalar");
    const politika = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'\">";
    const yatayKaydirma = `<style>
        @media(max-width: 720px) {
            body { min-width: 0; }
            main, section, .duzen { min-width: 0; max-width: 100%; }
            .ajans-tablo { display: block; max-width: 100%; min-width: 0; overflow-x: auto; }
            .ajans-tablo > table { display: table; width: max-content; min-width: 100%; max-width: none; }
            .ajans-tablo th, .ajans-tablo td { white-space: normal; min-width: 5rem; max-width: 16rem; }
        }
    </style>`;
    function sec(sira) {
        const sayfa = sayfalar[sira];
        // Tarayıcı pasif kaynakları önceden yüklemeden önce içeriği etkisiz bir şablonda işle.
        const icerik = document.createElement("template");
        icerik.innerHTML = sayfa.html;
        icerik.content.querySelectorAll("base, link, meta, iframe, frame, object, embed, audio, video, source, track")
            .forEach(eleman => eleman.remove());
        icerik.content.querySelectorAll("[src], [srcset], [poster], [background]").forEach(eleman => {
            for (const ad of ["src", "srcset", "poster", "background"]) {
                if (ad === "src" && eleman.tagName === "IMG" && /^data:image\/(png|jpeg|gif|webp);base64,/i.test(eleman.getAttribute(ad) || "")) continue;
                eleman.removeAttribute(ad);
            }
        });
        icerik.content.querySelectorAll("[href], [xlink\\:href]").forEach(eleman => {
            for (const ad of ["href", "xlink:href"]) {
                const hedef = eleman.getAttribute(ad);
                if (hedef !== null && !hedef.startsWith("#")) eleman.removeAttribute(ad);
            }
        });
        icerik.content.querySelectorAll("table").forEach(tablo => {
            const varOlan = tablo.parentElement?.matches(".tablo-kap");
            const cerceve = varOlan ? tablo.parentElement : document.createElement("div");
            if (!varOlan) {
                tablo.replaceWith(cerceve);
                cerceve.append(tablo);
            }
            cerceve.classList.add("ajans-tablo");
            cerceve.tabIndex = 0;
            cerceve.setAttribute("role", "region");
            cerceve.setAttribute("aria-label", "Yatay kaydırılabilen tablo");
        });
        const baglantiBetigi = sira === 0 ? `<script>
            document.addEventListener("click", event => {
                const bag = event.target.closest("a[href^='#demo-']");
                if (!bag) return;
                event.preventDefault();
                parent.postMessage({demo: Number(bag.getAttribute("href").slice(6))}, "*");
            });
        <\/script>` : "";
        const geciciDepo = sira > 0 ? `<script>
            try { void window.localStorage; }
            catch {
                const kayitlar = new Map();
                Object.defineProperty(window, "localStorage", {value: {
                    getItem: key => kayitlar.get(key) ?? null,
                    setItem: (key, value) => kayitlar.set(key, String(value)),
                    removeItem: key => kayitlar.delete(key)
                }});
            }
        <\/script>` : "";
        cerceve.srcdoc = "<!doctype html><html lang=tr><head><meta charset=utf-8>" +
            '<meta name="viewport" content="width=device-width, initial-scale=1">' +
            politika + geciciDepo + "</head><body>" + icerik.innerHTML + yatayKaydirma + baglantiBetigi + "</body></html>";
        cerceve.title = sayfa.ad;
        Array.from(dugmeler.children).forEach((dugme, i) => dugme.setAttribute("aria-pressed", String(i === sira)));
    }
    dugmeler.replaceChildren(...sayfalar.map((sayfa, i) => {
        const dugme = document.createElement("button");
        dugme.textContent = sayfa.ad;
        dugme.addEventListener("click", () => sec(i));
        return dugme;
    }));
    eleman("gosterim").hidden = false;
    sec(paket.acilis === 1 && sayfalar.length > 1 ? 1 : 0);
}

window.addEventListener("message", event => {
    if (event.source !== cerceve.contentWindow || event.origin !== "null") return;
    const sira = event.data?.demo;
    if (Number.isInteger(sira) && sira >= 0) eleman("sayfalar").children[sira + 1]?.click();
});

let oturumBelirteci = "";
function githubBelirteci() {
    const belirtec = oturumBelirteci || eleman("github-token").value.trim();
    if (!/^github_pat_[A-Za-z0-9_]+$/.test(belirtec)) {
        gezin("ayarlar");
        throw new Error("Bu cihazı bir kez bağlayın: Ayarlar → Cihazı bağla.");
    }
    return belirtec;
}

async function oturumuYukle() {
    oturumBelirteci = await kayitliBelirtec();
    const bitis = localStorage.getItem("ajans-belirtec-bitis");
    eleman("oturum-durum").textContent = oturumBelirteci
        ? "Bu cihaz bağlı." + (bitis ? ` Belirteç bitişi: ${bitis}. Süre dolunca yeniden bağlamanız gerekir.` : "")
        : "Cihaz bağlı değil. Görev başlatmak için bir kez bağlayın.";
    eleman("oturum-kapat").hidden = !oturumBelirteci;
}

async function sunucuAnahtari(belirtec) {
    const kayitli = localStorage.getItem("ajans-sunucu-anahtari");
    if (kayitli && /^[A-Za-z0-9_-]{86,88}$/.test(kayitli)) return b64uCoz(kayitli);
    eleman("durum").textContent = "Cihaz güvenli anahtarı GitHub'dan alınıyor (yalnızca ilk kez)…";
    const cevap = await github("/workflows/mobil.yml/dispatches", belirtec, {ref: "main", inputs: {islem: "cihaz-anahtari"}});
    const numara = String((await cevap.json().catch(() => ({}))).workflow_run_id);
    if (!calistirmaKodu.test(numara)) throw new Error("Anahtar çalıştırması başlatılamadı.");
    for (let deneme = 0; deneme < 30; deneme++) {
        await new Promise(tamam => setTimeout(tamam, deneme ? 6000 : 3000));
        const is = await (await github("/runs/" + numara, belirtec)).json();
        if (is.status !== "completed") continue;
        if (is.conclusion !== "success") throw new Error("Anahtar çalıştırması başarısız oldu.");
        const liste = await (await github("/runs/" + numara + "/artifacts", belirtec)).json();
        const a = liste.artifacts.find(x => x.name === "ajans-anahtar" && !x.expired);
        if (!a) throw new Error("Anahtar dosyası bulunamadı.");
        const metin = decoder.decode(await githubPaketi(await github("/artifacts/" + a.id + "/zip", belirtec, null, true))).trim();
        if (!/^[A-Za-z0-9_-]{86,88}$/.test(metin)) throw new Error("Sunucu anahtarı biçimi geçersiz.");
        localStorage.setItem("ajans-sunucu-anahtari", metin);
        return b64uCoz(metin);
    }
    throw new Error("Anahtar çalıştırması zamanında bitmedi; birazdan tekrar deneyin.");
}

async function istekPaketi(istek, belirtec, paketParolasi) {
    if (paketParolasi) return istekSifrele(istek, paketParolasi);   // eski parola kipi (isteğe bağlı)
    return zarfSifrele(istek, await sunucuAnahtari(belirtec));
}

async function github(rota, belirtec, veri, zip = false) {
    const basliklar = {Authorization: "Bearer " + belirtec};
    if (!zip) {
        basliklar.Accept = "application/vnd.github+json";
        basliklar["X-GitHub-Api-Version"] = "2026-03-10";
    }
    if (veri) basliklar["Content-Type"] = "application/json";
    let donus;
    try {
        donus = await fetch(githubHavuzu + rota, {
            method: veri ? "POST" : "GET", headers: basliklar,
            body: veri ? JSON.stringify(veri) : undefined, credentials: "omit",
            cache: "no-store", referrerPolicy: "no-referrer", redirect: zip ? "follow" : "error",
            signal: AbortSignal.timeout?.(20000)
        });
    } catch {
        throw new Error("GitHub bağlantısı doğrulanamadı. Tekrar göndermeden önce özel çalıştırmaları kontrol edin.");
    }
    const bitis = donus.headers.get("github-authentication-token-expiration");
    if (bitis) localStorage.setItem("ajans-belirtec-bitis", bitis.slice(0, 16));
    if (donus.status === 401) {
        throw new Error("Oturum süresi doldu veya belirteç geçersiz. Ayarlar → Cihazı bağla ile yeniden yetkilendirin.");
    }
    if (donus.status === 404 || donus.status === 403) {
        throw new Error("GitHub erişimi reddedildi. Belirtecin bu özel depoya ve Actions’a yetkisini kontrol edin.");
    }
    if (!donus.ok) throw new Error(`GitHub isteği tamamlanamadı (HTTP ${donus.status}).`);
    return donus;
}

async function githubPaketi(donus) {
    if (!donus.body || Number(donus.headers.get("Content-Length")) > zipSiniri) {
        throw new Error("GitHub paketi boyut sınırını aşıyor veya okunamıyor.");
    }
    const okuyucu = donus.body.getReader();
    const parcalar = [];
    let toplam = 0;
    try {
        while (true) {
            const {done, value} = await okuyucu.read();
            if (done) break;
            toplam += value.length;
            if (toplam > zipSiniri) throw new Error("GitHub paketi boyut sınırını aşıyor.");
            parcalar.push(value);
        }
    } finally {
        await okuyucu.cancel().catch(() => {});
    }
    return zipPaketiOku(new Uint8Array(await new Blob(parcalar).arrayBuffer()));
}

function sunumuTemizle() {
    eleman("gosterim").hidden = true;
    eleman("sayfalar").replaceChildren();
    cerceve.removeAttribute("srcdoc");
}

async function githubSonucu(kod, belirtec, paketParolasi, bekle) {
    if (!calistirmaKodu.test(kod)) throw new Error("Geçerli çalıştırma numarasını girin.");
    const durum = eleman("durum");
    for (let deneme = 0; deneme < (bekle ? 18 : 1); deneme++) {
        const is = await (await github("/runs/" + kod, belirtec)).json();
        if (is.path?.split("@")[0] !== ".github/workflows/mobil.yml" ||
            is.head_branch !== "main" || is.event !== "workflow_dispatch") {
            throw new Error("Bu çalıştırma Ajans Mobil’e ait değil.");
        }
        if (is.status === "completed") {
            const liste = await (await github("/runs/" + kod + "/artifacts", belirtec)).json();
            const paket = liste.artifacts.find(a => !a.expired &&
                ["ajans-sunum", "ajans-durum", "ajans-prova"].includes(a.name));
            if (!paket || !calistirmaKodu.test(String(paket.id))) {
                durum.textContent = is.conclusion === "success"
                    ? "Çalıştırma bitti. Açılabilecek paket bulunamadı."
                    : "Çalıştırma tamamlanamadı. Ayrıntıları özel GitHub çalıştırmalarından açın.";
                return;
            }
            const indir = await github("/artifacts/" + paket.id + "/zip", belirtec, null, true);
            goster(await paketAc(await githubPaketi(indir), paketParolasi));
            durum.textContent = is.conclusion === "success" ? "Şifreli sonuç açıldı." : "Kısmi şifreli sonuç açıldı.";
            if (!eleman("gosterim").hidden) eleman("gosterim").scrollIntoView({block: "start"});
            return;
        }
        durum.textContent = "Görev GitHub’da çalışıyor. Bu sayfayı kapatsanız da devam eder.";
        if (bekle && deneme < 17) await new Promise(tamam => setTimeout(tamam, 10000));
    }
    durum.textContent = "Görev sürüyor. Daha sonra GitHub sonucunu aç düğmesiyle tekrar kontrol edin.";
}

function githubKilit(durum) {
    githubIslemSuruyor = durum;
    for (const id of ["github-ac", "ac", "talep-gonder", "devam-gonder", "github-token", "kilitle", "cihaz-bagla"]) eleman(id).disabled = durum;
    for (const e of document.querySelectorAll(".esitle")) e.disabled = durum;
}

eleman("github-token").addEventListener("input", () => {
    eleman("talep-gonder").textContent = "Başlat";
    eleman("devam-gonder").textContent = "Görevi sürdür";
});

eleman("cihaz-bagla").addEventListener("click", async () => {
    const durum = eleman("durum");
    githubKilit(true);
    try {
        const belirtec = eleman("github-token").value.trim();
        await belirtecKaydet(belirtec);
        await github("/workflows/mobil.yml", belirtec);          // yetki doğrulaması
        eleman("github-token").value = "";
        await oturumuYukle();
        await sunucuAnahtari(oturumBelirteci);
        durum.textContent = "Cihaz bağlandı. Artık yalnızca komutunuzu yazıp Başlat’a dokunun.";
        gezin("ana");
    } catch (hata) {
        durum.textContent = hata.message;
    } finally {
        githubKilit(false);
    }
});
eleman("oturum-kapat").addEventListener("click", async () => {
    await oturumKapat();
    for (const a of ["ajans-sunucu-anahtari", "ajans-belirtec-bitis"]) localStorage.removeItem(a);
    oturumBelirteci = "";
    await oturumuYukle();
    eleman("durum").textContent = "Bu cihazın oturumu kapatıldı; kayıtlı belirteç ve cihaz anahtarı silindi.";
});
oturumuYukle().catch(() => {});

async function baslat(islem, kod, belirtec, paketParolasi) {
    const girdiler = kod ? {islem, paket: kod} : {islem};
    const cevap = await github("/workflows/mobil.yml/dispatches", belirtec, {ref: "main", inputs: girdiler});
    const kayit = await cevap.json().catch(() => ({}));
    const numara = String(kayit.workflow_run_id);
    if (!calistirmaKodu.test(numara))
        throw new Error("İstek kabul edildi ancak çalıştırma numarası alınamadı. GitHub çalıştırmalarını kontrol edin.");
    if (islem === "sifreli-talep") {
        localStorage.setItem("ajans-son-arastirma", JSON.stringify({calistirma: numara, zaman: Date.now()}));
    }
    eleman("calistirma").value = numara;
    sunumuTemizle();
    await githubSonucu(numara, belirtec, paketParolasi, true);
}

async function githubAkisi(islem, istek) {
    if (githubIslemSuruyor) return;
    githubKilit(true);
    try {
        const belirtec = githubBelirteci();
        const paketParolasi = parola();
        const kod = istek ? await istekPaketi(istek, belirtec, paketParolasi)
            : (paketParolasi ? "" : await istekPaketi({}, belirtec, null));   // yanıt bu cihaza şifrelenir
        await baslat(islem, kod, belirtec, paketParolasi);
    } catch (hata) {
        eleman("durum").textContent = hata instanceof DOMException ? "Şifreli sonuç açılamadı." : hata.message;
    } finally {
        githubKilit(false);
    }
}

window.addEventListener("hashchange", rota);
panoCiz();
for (const e of document.querySelectorAll(".esitle")) e.addEventListener("click", () => githubAkisi("durum-listesi"));

eleman("baglanti-kaydet").addEventListener("click", () => {
    try {
        if (!parola()) throw new Error("Eski paketler için mobil paket parolasını girin.");
        eleman("durum").textContent = "Parola yalnızca bu sekmede, eski paketleri açmak için hazır.";
        gezin("ana");
    } catch (hata) {
        eleman("durum").textContent = hata.message;
    }
});
eleman("kilitle").addEventListener("click", () => {
    for (const id of ["parola", "github-token", "calistirma", "kod", "paket"]) eleman(id).value = "";
    for (const id of ["talep", "devam"]) eleman(id).reset();
    eleman("metin").dispatchEvent(new Event("input"));
    eleman("github-token").dispatchEvent(new Event("input"));
    eleman("cikti").hidden = true;
    taslaklar.clear();
    Object.assign(gorunum, {musteriler: [], gorevler: [], firsatlar: [], yuklendi: false});
    eleman("musteri-baslik").textContent = "Müşteri dosyası";
    eleman("musteri-icerik").replaceChildren();
    sunumuTemizle();
    panoCiz();
    eleman("durum").textContent = "Bu oturumdaki erişim ve müşteri verileri temizlendi.";
});

const metinKutusu = eleman("metin");
metinKutusu.addEventListener("input", () => {
    eleman("karakter").textContent = `${metinKutusu.value.length.toLocaleString("tr-TR")} / 12.000`;
});
Promise.resolve().then(() => navigator.serviceWorker?.register("sw.js?v=6")).catch(() => {});

eleman("github-ac").addEventListener("click", async () => {
    if (githubIslemSuruyor) return;
    githubKilit(true);
    sunumuTemizle();
    try {
        const kod = eleman("calistirma").value.trim();
        await githubSonucu(kod, githubBelirteci(), parola(), false);
    } catch (hata) {
        eleman("durum").textContent = hata instanceof DOMException ? "Şifreli sonuç açılamadı." : hata.message;
    } finally {
        githubKilit(false);
    }
});

eleman("ac").addEventListener("click", async () => {
    const durum = eleman("durum");
    eleman("ac").disabled = true;
    sunumuTemizle();
    try {
        const dosya = eleman("paket").files[0];
        durum.textContent = "Paket açılıyor…";
        goster(await paketAc(await dosyaOku(dosya), parola()));
        durum.textContent = "";
    } catch (hata) {
        durum.textContent = hata instanceof DOMException ? "Paket açılamadı. Parolayı ve dosyayı kontrol edin." : hata.message;
    } finally {
        eleman("ac").disabled = false;
    }
});

for (const id of ["talep", "devam"]) {
    eleman(id).addEventListener("submit", async event => {
        event.preventDefault();
        if (githubIslemSuruyor) return;
        githubKilit(true);
        const durum = eleman("durum");
        eleman("cikti").hidden = true;
        eleman("kod").value = "";
        try {
            const istek = Object.fromEntries(new FormData(event.currentTarget));
            if (id === "talep") {   // salt okunur sorgular oturum olmasa da araştırmaya düşmez
                const y = komutYorumla(istek.metin || istek.talep || "");
                const sonuc = y.tur === "sistem-durumu" ? await sistemDurumu(oturumBelirteci || eleman("github-token").value.trim())
                    : y.tur === "genel" || !oturumBelirteci ? null : await komutCalistir(y, githubBelirteci());
                if (sonuc) { durum.textContent = sonuc; konus(sonuc); return; }
            }
            if (id === "talep") {
                istek.claude_plan = true;
                istek.kip = talimatKipi;
            }
            const paketParolasi = parola();
            const belirtecVar = Boolean(oturumBelirteci || eleman("github-token").value.trim());
            if (!belirtecVar && !paketParolasi) {
                gezin("ayarlar");
                throw new Error("Bu cihazı bir kez bağlayın (Ayarlar → Cihazı bağla); talimat formda kalır.");
            }
            const kod = belirtecVar ? await istekPaketi(istek, githubBelirteci(), paketParolasi)
                : await istekSifrele(istek, paketParolasi);
            if (kod.length > 60000) throw new Error("Şifreli talep fazla uzun. Metni kısaltın.");
            if (belirtecVar) {
                durum.textContent = "Görev başlatıldı. Bilgisayarınız kapalı olsa da GitHub'da çalışır.";
                await baslat("sifreli-talep", kod, githubBelirteci(), paketParolasi);
            } else {
                eleman("kod").value = kod;
                eleman("cikti").hidden = false;
                eleman("teknik").open = true;
                gezin("ayarlar");
                durum.textContent = "Şifreli talep hazır.";
            }
        } catch (hata) {
            durum.textContent = hata instanceof DOMException ? "Şifreli sonuç açılamadı." : hata.message;
        } finally {
            githubKilit(false);
        }
    });
}

eleman("kopyala").addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(eleman("kod").value);
        eleman("durum").textContent = "Şifreli talep kopyalandı.";
    } catch {
        eleman("kod").select();
        eleman("durum").textContent = "Seçili şifreli metni kopyalayın.";
    }
});

// Teslimatlar: ürünler panel içinde değil, ayrı HTTPS adreslerinde tarayıcıda açılır.
const TESLIM_KATALOG = "https://emre5528.github.io/ajans-urunler/urunler.json";
const TESLIM_TABAN = "https://emre5528.github.io/ajans-urunler/";
async function teslimatlariYukle() {
    const kutu = eleman("teslim-liste");
    try {
        const yanit = await fetch(TESLIM_KATALOG, {cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer"});
        if (!yanit.ok) throw new Error("HTTP " + yanit.status);
        const veri = await yanit.json();
        const urunler = Array.isArray(veri.urunler) ? veri.urunler : [];
        kutu.replaceChildren();
        if (!urunler.length) { kutu.textContent = "Henüz yayımlanmış ürün yok."; return; }
        for (const u of urunler) {
            const adres = String(u.url || "");
            if (!adres.startsWith(TESLIM_TABAN)) continue;   // yalnızca ürün alanındaki adresler
            const kart = document.createElement("article");
            const baslik = document.createElement("strong"); baslik.textContent = String(u.ad || u.slug);
            const aciklama = document.createElement("p"); aciklama.textContent = String(u.aciklama || "");
            const etiket = document.createElement("small");
            etiket.textContent = (u.statik ? "Statik prototip · kurgusal işletme" : "Canlı uygulama") +
                (Array.isArray(u.canli_icin) && u.canli_icin.length ? " · Canlı için gerekir: " + u.canli_icin.join(", ") : "");
            const ac = document.createElement("a");
            ac.href = adres; ac.target = "_blank"; ac.rel = "noopener noreferrer"; ac.className = "dugme"; ac.textContent = "Tarayıcıda aç ↗";
            kart.append(baslik, aciklama, etiket, ac);
            kutu.appendChild(kart);
        }
        if (veri.guncelleme) { const n = document.createElement("small"); n.textContent = "Son yayın: " + String(veri.guncelleme); kutu.appendChild(n); }
    } catch (hata) {
        kutu.textContent = "Teslimat listesi alınamadı (" + hata.message + "). Bağlantıyı kontrol edip Yenile’ye dokunun.";
    }
}
eleman("teslim-yenile").addEventListener("click", () => { teslimatlariYukle(); ozelTeslimatlar(); });

// Ürün üret (Issue #9): bulut üretim zinciri. Talep cihaz zarfıyla şifrelenir; ilerleme GitHub adımlarından,
// sonuç ajans-urunler/durum/<kod>.json'dan (kişisel veri içermez) okunur.
const URETIM_DURUM = "https://emre5528.github.io/ajans-urunler/durum/";
const ASAMA_AD = {puan: "Kalite puanı (100)", plan: "Plan", arastirma: "Araştırma (Gemini)", iskele: "İskele", fotograf: "Lisanslı fotoğraflar", uretim: "Tasarım ve kod (Claude)",
    kalite: "Kalite kapısı", gorsel_inceleme: "Görsel inceleme", teknik_inceleme: "Teknik inceleme", senaryo: "Uçtan uca test",
    testler: "Python testleri", imza: "CI imzası", yayin: "Yayın", dogrulama: "Canlı doğrulama"};
const DURUM_AD = {iptal: "İptal edildi", tamamlandi: "Tamamlandı", basarisiz: "Başarısız", calisiyor: "Çalışıyor", yayin_bekliyor: "Yayın bekliyor", beklemede: "Kuyrukta (limit/erişim)"};
const ASAMA_DURUM = {tamamlandi: "✓", basarisiz: "✗ başarısız", atlandi: "atlandı", onariliyor: "onarılıyor", calisiyor: "…", beklemede: "⏸ beklemede"};
function binlik(n) { return new Intl.NumberFormat("tr-TR").format(Math.round(Number(n) || 0)); }
function uretimKayitlari() { try { return JSON.parse(localStorage.getItem("ajans-uretimler") || "[]"); } catch { return []; } }
function uretimKaydet(k) {
    const l = uretimKayitlari().filter(x => x.kod !== k.kod);
    l.unshift(k);
    localStorage.setItem("ajans-uretimler", JSON.stringify(l.slice(0, 12)));
}
async function uretimDurumuOku(kod) {
    if (!/^UR-[0-9a-f]{8}$/.test(kod)) return null;
    try {
        const y = await fetch(URETIM_DURUM + kod + ".json", {cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer"});
        return y.ok ? await y.json() : null;
    } catch { return null; }
}
function uretimCiz(kutu, d, adimlar) {
    kutu.replaceChildren();
    const baslik = document.createElement("article");
    const b = document.createElement("strong");
    b.textContent = d ? (d.urun?.ad ? String(d.urun.ad) + " · " : "") + (DURUM_AD[d.durum] || String(d.durum)) : "Bulutta çalışıyor";
    baslik.append(b);
    if (d?.hata) { const h = document.createElement("p"); h.textContent = "Durduğu yer: " + String(d.hata); baslik.append(h); }
    if (d?.url && String(d.url).startsWith(TESLIM_TABAN)) {
        const a = document.createElement("a");
        a.href = d.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.className = "dugme";
        a.textContent = d.durum === "tamamlandi" ? "Ürünü aç ↗" : "Yayın adresi ↗";
        a.dataset.testid = "uretim-baglanti";
        baslik.append(a);
    }
    const tur = document.createElement("small");
    tur.textContent = d?.tur ? String(d.tur) : "DEMO · kurgusal ürün · statik prototip";
    baslik.append(tur);
    if (d?.durum === "beklemede") {
        const k = document.createElement("p");
        k.textContent = "Kuyrukta: " + String(d.neden || "model limiti") + (d.yeniden_deneme ? " · yeniden deneme: " + new Date(d.yeniden_deneme).toLocaleString("tr-TR") : "")
            + " · " + String(d.deneme || 1) + ". deneme. Kaldığı aşamadan otomatik devam eder.";
        baslik.append(k);
    }
    if (Number.isFinite(d?.kalite_puan)) {   // 100 puanlık kalite puanı (hedef 90)
        const q = document.createElement("p");
        q.dataset.testid = "uretim-puan";
        q.textContent = "Kalite puanı: " + d.kalite_puan + "/100 (hedef 90)";
        baslik.append(q);
    }
    if (d?.olcum) {   // kullanım ölçümü (sır içermez; abonelik kullanımı faturalanmaz)
        const o = document.createElement("small");
        o.dataset.testid = "uretim-olcum";
        o.textContent = "Ölçüm: " + binlik(d.olcum.toplam_token) + " token · " + binlik(d.olcum.cagri) + " model çağrısı · "
            + binlik((d.olcum.sure_s || 0) / 60) + " dk model süresi";
        baslik.append(document.createElement("br"), o);
    }
    kutu.append(baslik);
    const liste = document.createElement("ol");
    if (d?.asamalar?.length) {
        for (const a of d.asamalar) {
            const li = document.createElement("li");
            const om = d.olcum_asama?.[a.ad];
            li.textContent = (ASAMA_AD[a.ad] || String(a.ad)) + " — " + (ASAMA_DURUM[a.durum] || String(a.durum)) + (a.not ? " · " + String(a.not) : "")
                + (om?.toplam_token ? " · " + binlik(om.toplam_token) + " token" : "");
            liste.append(li);
        }
    } else if (adimlar?.length) {
        for (const s of adimlar) {
            const li = document.createElement("li");
            li.textContent = String(s.name) + " — " + String(s.conclusion || s.status);
            liste.append(li);
        }
    }
    kutu.append(liste);
}
async function uretimIzle(kayit, belirtec) {
    const kutu = eleman("uretim-durum");
    for (let i = 0; i < 480; i++) {   // en fazla ~2 saat (15 sn aralık)
        let adimlar = null, is = null;
        if (belirtec && kayit.calistirma) {
            try {
                is = await (await github("/runs/" + kayit.calistirma, belirtec)).json();
                const isler = await (await github("/runs/" + kayit.calistirma + "/jobs", belirtec)).json();
                adimlar = (isler.jobs || []).flatMap(j => (j.steps || []).filter(s => !/^(Set up|Post |Complete|Run actions)/.test(s.name)));
            } catch { /* çevrimdışı olabilir; durum dosyasıyla devam */ }
        }
        const d = await uretimDurumuOku(kayit.kod);
        uretimCiz(kutu, d, adimlar);
        if (d && ["tamamlandi", "basarisiz", "beklemede", "iptal"].includes(d.durum) && (!is || is.status === "completed")) return d;
        if (is && is.status === "completed" && !d) {
            uretimCiz(kutu, {durum: "basarisiz", hata: "Çalıştırma durum kaydı yazmadan bitti (" + is.conclusion + ")"}, adimlar);
            return null;
        }
        await new Promise(t => setTimeout(t, 15000));
    }
}
async function uretimGecmisi() {
    const kutu = eleman("uretim-gecmis");
    kutu.replaceChildren();
    for (const k of uretimKayitlari()) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "ikincil";
        b.textContent = k.kod + " · " + new Date(k.zaman).toLocaleString("tr-TR");
        b.addEventListener("click", () => uretimIzle(k, oturumBelirteci || null));
        kutu.append(b);
    }
    if (!kutu.children.length) kutu.textContent = "Henüz üretim yok.";
}
eleman("uretim-baslat").addEventListener("click", async () => {
    if (githubIslemSuruyor) return;
    const talep = eleman("uretim-talep").value.trim(), sektor = eleman("uretim-sektor").value;
    const kutu = eleman("uretim-durum");
    if (talep.length < 10) { kutu.textContent = "Talebi en az 10 karakterle yazın."; return; }
    githubKilit(true);
    eleman("uretim-baslat").disabled = true;
    try {
        const belirtec = githubBelirteci();
        const kod = "UR-" + Array.from(crypto.getRandomValues(new Uint8Array(4)), x => x.toString(16).padStart(2, "0")).join("");
        const paket = await istekPaketi({kip: "urun-uret", talep, sektor, kod}, belirtec, null);
        const cevap = await github("/workflows/uretim.yml/dispatches", belirtec, {ref: "main", inputs: {paket}});
        const numara = String((await cevap.json().catch(() => ({}))).workflow_run_id || "");
        const kayit = {kod, calistirma: calistirmaKodu.test(numara) ? numara : null, zaman: Date.now()};
        uretimKaydet(kayit);
        uretimGecmisi();
        kutu.textContent = "Görev " + kod + " buluta gönderildi. Sayfayı kapatabilirsiniz; Ürün üret ekranından tekrar izleyebilirsiniz.";
        eleman("uretim-talep").value = "";
        githubKilit(false);
        await uretimIzle(kayit, belirtec);
    } catch (hata) {
        kutu.textContent = hata.message || "Üretim başlatılamadı.";
    } finally {
        githubKilit(false);
        eleman("uretim-baslat").disabled = false;
    }
});

// ---------------- Ses (V2 Aşama 4): Türkçe konuşma tanıma, sesli komut, sesli yanıt, tanılama ----------------
// Konuşma tarayıcının yerleşik tanıyıcısıyla (iOS'ta Apple, Chrome'da Google) metne çevrilir; ses kaydı SAKLANMAZ.
const tanima = window.SpeechRecognition || window.webkitSpeechRecognition;
const mikrofon = eleman("mikrofon");
const mikrofonBilgi = eleman("mikrofon-bilgi");
const SES_HATA = {
    "not-allowed": "Mikrofon izni verilmedi. Ayarlar → Safari → Mikrofon (veya bu sitenin izinleri) bölümünden izin verin.",
    "service-not-allowed": "iOS bu görünümde konuşma tanımaya izin vermiyor (ana ekrandan açılan uygulamada sık görülür). Paneli Safari'de açın veya klavyedeki mikrofonu kullanın.",
    "audio-capture": "Mikrofon bulunamadı ya da başka bir uygulama kullanıyor.",
    "network": "Konuşma tanıma için internet bağlantısı gerekli.",
    "no-speech": "Ses algılanmadı. Mikrofona yakın konuşup tekrar deneyin.",
    "aborted": "Dinleme durduruldu.",
    "language-not-supported": "Türkçe konuşma tanıma bu cihazda desteklenmiyor. Ayarlar → Genel → Klavye → Dikte dilini kontrol edin."
};
function bagimsizMi() { return window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true; }
function sesliYanitAcik() { return localStorage.getItem("ajans-sesli-yanit") === "1"; }
let aktifSes = null;
function konus(metin, secenek = {}) {   // test çağrısı doğrudan kullanıcı dokunuşundan gelir
    if ((!secenek.test && !sesliYanitAcik()) || !("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window) || !metin) return false;
    const motor = window.speechSynthesis;
    const bildir = secenek.bildir || (() => {});
    try {
        // Boş motoru iptal etmek iOS'ta sonraki konuşmayı kesebilir.
        if (motor.speaking || motor.pending) motor.cancel();
        const s = new SpeechSynthesisUtterance(String(metin).slice(0, 600));
        s.lang = "tr-TR";
        const ses = motor.getVoices().find(v => /^tr(-|_|$)/i.test(v.lang));
        if (ses) s.voice = ses;
        s.rate = 1.02;
        s.volume = 1;
        aktifSes = s; // Safari için nesneyi olaylar tamamlanana kadar tut.
        let basladi = false, bitti = false;
        const sure = setTimeout(() => {
            if (!basladi && !bitti) bildir("Ses başlatılmadı. Medya sesini ve ses çıkışını kontrol edip yeniden dokunun.");
        }, 5000);
        const tamam = () => { bitti = true; clearTimeout(sure); if (aktifSes === s) aktifSes = null; };
        s.onstart = () => { basladi = true; clearTimeout(sure); bildir("Ses oynatılıyor."); };
        s.onend = () => { tamam(); bildir("Ses motoru tamamlandı. Sesi duyup duymadığınızı kontrol edin."); };
        s.onerror = e => { tamam(); bildir("Ses hatası: " + String(e.error || "bilinmiyor")); };
        if (motor.paused) motor.resume();
        motor.speak(s);
        return true;
    } catch (e) {
        bildir("Ses başlatılamadı: " + String(e.message || "bilinmiyor"));
        return false;
    }
}
// Sesli komutlar: kısa, yerel yorum; diğer her şey talimat metnine yazılır (bağlam korunur, gönderim kullanıcıda)
function sesliKomut(metin) {
    if (sistemSorgusu(metin)) {
        sistemDurumu(oturumBelirteci || eleman("github-token").value.trim()).then(m => {
            mikrofonBilgi.textContent = m; eleman("durum").textContent = m; konus(m);
        });
        return "Sistem durumu okunuyor…";
    }
    const k = metin.toLocaleLowerCase("tr").replace(/[.!?]/g, "").trim();
    if (/^(durum|son durum|görev durumu|son üretim|üretim durumu)\b/.test(k)) {
        const son = uretimKayitlari()[0];
        if (!son) { konus("Henüz üretim görevi yok."); return "Henüz üretim görevi yok."; }
        uretimDurumuOku(son.kod).then(d => {
            const m = d ? `${d.urun?.ad || son.kod}: ${DURUM_AD[d.durum] || d.durum}. ` + (d.hata ? "Durduğu yer: " + d.hata : d.url ? "Bağlantı hazır." : "")
                : `${son.kod} için durum kaydı henüz yok; görev çalışıyor olabilir.`;
            mikrofonBilgi.textContent = m;
            konus(m);
        });
        return "Son üretimin durumu okunuyor…";
    }
    if (/^(gönder|başlat|görevi başlat)$/.test(k)) { eleman("talep-gonder").click(); konus("Görev gönderiliyor."); return "Görev gönderiliyor."; }
    if (/^(temizle|sil)$/.test(k)) { metinKutusu.value = ""; metinKutusu.dispatchEvent(new Event("input")); return "Metin temizlendi."; }
    if (/^(sesli yanıtı (aç|kapat))$/.test(k)) {
        localStorage.setItem("ajans-sesli-yanit", k.endsWith("aç") ? "1" : "0");
        return "Sesli yanıt " + (k.endsWith("aç") ? "açıldı." : "kapatıldı.");
    }
    return null;
}
if (!tanima) {
    mikrofon.textContent = "Klavye diktesine geç";
    mikrofon.addEventListener("click", () => {
        metinKutusu.focus();
        mikrofonBilgi.textContent = "Bu tarayıcıda doğrudan konuşma tanıma yok. Klavyedeki mikrofon simgesine dokunun.";
    });
} else {
    let kayit = null, sonHata = "";
    mikrofon.addEventListener("click", () => {
        if (kayit) { kayit.stop(); return; }
        const once = metinKutusu.value;
        let kesin = "";
        sonHata = "";
        try {
            kayit = new tanima();
            kayit.lang = "tr-TR";
            kayit.interimResults = true;      // konuşurken canlı yazı
            kayit.continuous = true;          // duraklamalarda kesilmesin; ikinci dokunuşla durur
            kayit.maxAlternatives = 1;
            kayit.onstart = () => { mikrofon.textContent = "Dinliyorum… (durdurmak için dokunun)"; mikrofon.setAttribute("aria-pressed", "true"); mikrofonBilgi.textContent = "Konuşun; yazıya dökülüyor."; };
            kayit.onresult = olay => {
                let ara = "";
                for (let i = olay.resultIndex; i < olay.results.length; i++) {
                    const p = olay.results[i][0].transcript;
                    if (olay.results[i].isFinal) kesin += (kesin ? " " : "") + p.trim(); else ara += p;
                }
                metinKutusu.value = [once, kesin, ara].filter(Boolean).join(" ").slice(0, 12000);
                metinKutusu.dispatchEvent(new Event("input"));
            };
            kayit.onerror = olay => {
                sonHata = olay.error || "bilinmeyen";
                localStorage.setItem("ajans-ses-son-hata", sonHata + " · " + new Date().toISOString());
                mikrofonBilgi.textContent = (SES_HATA[sonHata] || "Konuşma tanıma hatası: " + sonHata + ". Klavye diktesini deneyin.")
                    + (sonHata === "service-not-allowed" && bagimsizMi() ? " (Şu an ana ekran uygulamasındasınız.)" : "");
            };
            kayit.onend = () => {
                kayit = null;
                mikrofon.textContent = "Mikrofonla yaz";
                mikrofon.setAttribute("aria-pressed", "false");
                if (!sonHata && kesin) {
                    const komut = sesliKomut(kesin);
                    if (komut) { metinKutusu.value = once; metinKutusu.dispatchEvent(new Event("input")); mikrofonBilgi.textContent = komut; }
                    else { mikrofonBilgi.textContent = "Yazıya döküldü. Kontrol edip Başlat'a dokunun ya da \"başlat\" deyin."; konus("Anladım. Göndermek için başlat deyin."); }
                } else if (!sonHata) {
                    mikrofonBilgi.textContent = SES_HATA["no-speech"];
                }
            };
            kayit.start();
        } catch (hata) {
            kayit = null;
            mikrofonBilgi.textContent = "Konuşma tanıma başlatılamadı (" + (hata?.name || "hata") + "). Klavye diktesini deneyin.";
        }
    });
}
// Ses testi (Ayarlar): cihazın gerçek yeteneklerini gösterir; gerçek cihaz kabul testi için
async function sesTesti() {
    const kutu = eleman("ses-testi-sonuc");
    let oynatma = "Ses başlatılıyor…";
    const satir = [
        "Konuşma tanıma API: " + (tanima ? "var" : "YOK"),
        "Görünüm: " + (bagimsizMi() ? "ana ekran uygulaması (PWA)" : "tarayıcı sekmesi"),
        "Güvenli bağlam (HTTPS): " + (window.isSecureContext ? "evet" : "HAYIR"),
        "Sesli yanıt (speechSynthesis): " + ("speechSynthesis" in window ? "var" : "YOK"),
        "Türkçe ses: " + (("speechSynthesis" in window && speechSynthesis.getVoices().some(v => /^tr/i.test(v.lang))) ? "var" : "bulunamadı (sistem sesi kullanılır)"),
        "Son tanıma hatası: " + (localStorage.getItem("ajans-ses-son-hata") || "yok")];
    const goster = () => { kutu.textContent = [...satir, oynatma].join("\n"); };
    // iOS kullanıcı etkileşimi korunmalı: herhangi bir await'ten önce speak çağrılır.
    if (!konus("Merhaba. Bu bir Türkçe sesli yanıt testidir.", {test: true, bildir: m => { oynatma = m; goster(); }}))
        oynatma = "Ses başlatılamadı; tarayıcı desteğini kontrol edin.";
    goster();
    try {
        const izin = await navigator.permissions?.query({name: "microphone"});
        if (izin) satir.push("Mikrofon izni: " + izin.state);
    } catch { satir.push("Mikrofon izni: tarayıcı sorgulamaya izin vermiyor"); }
    goster();
}
eleman("ses-testi").addEventListener("click", sesTesti);
const sesliKutu = eleman("sesli-yanit");
sesliKutu.checked = sesliYanitAcik();
sesliKutu.addEventListener("change", () => localStorage.setItem("ajans-sesli-yanit", sesliKutu.checked ? "1" : "0"));

// ---------------- Müşteri görüşmesi (V2 Aşama 3): hızlı ilk yanıt; geçmiş yalnızca bu cihazda ----------------
const GORUSME_ANAHTAR = "ajans-gorusme";
function gorusmeYukle() { try { return JSON.parse(localStorage.getItem(GORUSME_ANAHTAR) || '{"proje":"","turlar":[]}'); } catch { return {proje: "", turlar: []}; } }
function gorusmeKaydet(g) { localStorage.setItem(GORUSME_ANAHTAR, JSON.stringify({proje: g.proje, turlar: g.turlar.slice(-30)})); }
function tl(a) { return Array.isArray(a) && a.length === 2 ? binlik(a[0]) + "–" + binlik(a[1]) + " ₺" : "belirsiz"; }
function gorusmeCiz() {
    const g = gorusmeYukle(), kutu = eleman("gorusme-akis");
    kutu.replaceChildren();
    for (const t of g.turlar) {
        const m = document.createElement("article");
        m.className = "balon " + (t.rol === "kullanici" ? "ben" : "ajans");
        if (t.rol === "kullanici" || !t.veri) { m.textContent = String(t.metin); kutu.append(m); continue; }
        const v = t.veri;
        const b = (etiket, ic) => { const h = document.createElement("h3"); h.textContent = etiket; m.append(h); if (ic) m.append(ic); };
        const liste = xs => { const ul = document.createElement("ul"); for (const x of xs) { const li = document.createElement("li"); li.textContent = String(x); ul.append(li); } return ul; };
        const p = document.createElement("p"); p.textContent = String(v.yanit || v.ozet || ""); m.append(p);
        if (v.problemler?.length) b("Problemler", liste(v.problemler.map(x => ({soylenen: "Söylenen: ", cikarim: "Çıkarım: ", dogrulanmali: "Doğrulanmalı: "}[x.tur] || "") + x.problem)));
        if (v.sorular?.length) b("Müşteriye sorulacaklar", liste(v.sorular));
        if (v.cozumler?.length) b("Çözüm önerileri", liste(v.cozumler.map(c => `${c.ad}: ${c.nasil} (+ ${c.arti} / − ${c.eksi}; ${c.sure})`)));
        if (v.fiyat) b("Fiyat (TAHMİN)", liste([`Maliyet: ${tl(v.fiyat.maliyet_tl)}`, `Satış: ${tl(v.fiyat.satis_tl)}`, `Aylık: ${tl(v.fiyat.aylik_tl)}`, ...(v.fiyat.varsayimlar || []).map(x => "Varsayım: " + x)]));
        const alt = document.createElement("small");
        alt.textContent = (v.saglayici ? "Model: " + v.saglayici + " · " : "") + (v.model_gecisleri?.length ? "Geçiş: " + v.model_gecisleri.join("; ") + " · " : "") + (v.not || "") + (t.sure ? ` · yanıt ${t.sure} sn (model ${v.olcum?.model_sure_s ?? "?"} sn)` : "");
        m.append(alt);
        if (v.hata) { m.textContent = String(v.hata); }
        kutu.append(m);
    }
    eleman("gorusme-proje").value = g.proje || "";
    kutu.scrollTop = kutu.scrollHeight;
}
async function gorusmeYaniti(numara, belirtec, bas) {
    for (let i = 0; i < 40; i++) {   // ~4 dk
        const is = await (await github("/runs/" + numara, belirtec)).json();
        if (is.status === "completed") {
            const liste = await (await github("/runs/" + numara + "/artifacts", belirtec)).json();
            const p = liste.artifacts.find(a => !a.expired && a.name === "ajans-gorusme");
            if (!p) throw new Error("Görüşme yanıtı üretilemedi (" + is.conclusion + ").");
            const indir = await github("/artifacts/" + p.id + "/zip", belirtec, null, true);
            const v = await paketAc(await githubPaketi(indir), null);
            return {v, sure: Math.round((Date.now() - bas) / 1000)};
        }
        eleman("gorusme-bilgi").textContent = "Düşünüyorum… " + Math.round((Date.now() - bas) / 1000) + " sn";
        await new Promise(t => setTimeout(t, i < 6 ? 5000 : 8000));
    }
    throw new Error("Yanıt zamanında gelmedi; Ürün üret / görevler ekranından tekrar deneyin.");
}
async function gorusmeGonder() {
    if (githubIslemSuruyor) return;
    const metin = eleman("gorusme-mesaj").value.trim();
    if (metin.length < 2) return;
    const g = gorusmeYukle();
    g.proje = eleman("gorusme-proje").value.trim().slice(0, 200);
    g.turlar.push({rol: "kullanici", metin, zaman: Date.now()});
    gorusmeKaydet(g); gorusmeCiz();
    eleman("gorusme-mesaj").value = "";
    githubKilit(true); eleman("gorusme-gonder").disabled = true;
    const bas = Date.now();
    try {
        const belirtec = githubBelirteci();
        const gecmis = g.turlar.slice(-11, -1).map(t => ({rol: t.rol, metin: t.rol === "ajans" ? (t.veri?.ozet || t.metin || "") : t.metin}));
        const paket = await istekPaketi({kip: "gorusme", mesaj: metin, gecmis, proje: g.proje}, belirtec, null);
        const cevap = await github("/workflows/gorusme.yml/dispatches", belirtec, {ref: "main", inputs: {paket}});
        const numara = String((await cevap.json().catch(() => ({}))).workflow_run_id || "");
        if (!calistirmaKodu.test(numara)) throw new Error("Çalıştırma numarası alınamadı.");
        const {v, sure} = await gorusmeYaniti(numara, belirtec, bas);
        const g2 = gorusmeYukle();
        g2.turlar.push({rol: "ajans", metin: v.ozet || "", veri: v, sure, zaman: Date.now()});
        gorusmeKaydet(g2); gorusmeCiz();
        eleman("gorusme-bilgi").textContent = "İlk yanıt " + sure + " sn. " + ({derin_arastirma: "Öneri: derin araştırma.", urun_uret: "Öneri: ürün üretimi.", teklif_hazirla: "Öneri: teklif hazırla."}[v.sonraki_adim] || "");
        konus(v.yanit);
    } catch (hata) {
        eleman("gorusme-bilgi").textContent = hata.message || "Görüşme yanıtı alınamadı.";
    } finally {
        githubKilit(false); eleman("gorusme-gonder").disabled = false;
    }
}
function gorusmeOzeti() {
    const g = gorusmeYukle();
    return [g.proje ? "Proje: " + g.proje : "", ...g.turlar.map(t => (t.rol === "kullanici" ? "Müşteri/kullanıcı: " : "Ajans özeti: ") + (t.rol === "ajans" ? (t.veri?.ozet || "") : t.metin))]
        .filter(Boolean).join("\n").slice(-1400);
}
eleman("gorusme-gonder").addEventListener("click", gorusmeGonder);
eleman("gorusme-arastir").addEventListener("click", () => {   // onayla derin araştırma: ana komut alanına bağlamla aktar
    metinKutusu.value = "Bu görüşmedeki ihtiyaç için kaynaklı derin araştırma yap (rakipler, fiyatlar, çözümler):\n" + gorusmeOzeti();
    metinKutusu.dispatchEvent(new Event("input")); gezin("yeni");
});
eleman("gorusme-uret").addEventListener("click", () => {      // onayla ürün üretimi: Ürün üret ekranına bağlamla aktar
    const ozet = gorusmeOzeti();
    if (/yazılım|uygulama|backend|veritabanı|stok takibi|görev atama/i.test(ozet)) {
        metinKutusu.value = "Gerçek uygulama geliştir: " + ozet;
        metinKutusu.dispatchEvent(new Event("input")); gezin("yeni");
    } else { eleman("uretim-talep").value = ozet; gezin("urun-uret"); }
});
eleman("gorusme-yeni").addEventListener("click", () => { localStorage.removeItem(GORUSME_ANAHTAR); gorusmeCiz(); eleman("gorusme-bilgi").textContent = "Yeni görüşme başladı."; });
// Görüşme diktesi: tek oturum, duraklamalarda metni koru, kullanıcı bitirmeden analiz yok.
let gorusmeDinleme = null;
const gorusmeMikrofon = eleman("gorusme-mikrofon");
const gorusmeMesaj = eleman("gorusme-mesaj");
const gorusmeBilgi = eleman("gorusme-bilgi");
gorusmeMikrofon.setAttribute("aria-pressed", "false");
gorusmeMikrofon.addEventListener("click", () => {
    if (gorusmeDinleme) {
        gorusmeDinleme.durduruldu = true;
        try { gorusmeDinleme.k.stop(); } catch { gorusmeDinleme.k.abort(); }
        return;
    }
    if (!tanima) { gorusmeMesaj.focus(); gorusmeBilgi.textContent = "Klavyedeki mikrofonla dikte edebilirsiniz."; return; }
    if (window.speechSynthesis?.speaking) window.speechSynthesis.cancel();
    const d = {k: new tanima(), once: gorusmeMesaj.value.trim(), parcalar: [], durduruldu: false, hata: false};
    gorusmeDinleme = d;
    d.k.lang = "tr-TR";
    d.k.continuous = true;
    d.k.interimResults = true;
    d.k.maxAlternatives = 1;
    const goster = () => { gorusmeMesaj.value = [d.once, ...d.parcalar].filter(Boolean).join(" ").slice(0, 4000); };
    const bitir = () => {
        if (gorusmeDinleme !== d) return;
        gorusmeDinleme = null;
        gorusmeMikrofon.textContent = "🎙 Konuş";
        gorusmeMikrofon.setAttribute("aria-pressed", "false");
        eleman("gorusme-gonder").disabled = false;
        eleman("gorusme-yeni").disabled = false;
    };
    d.k.onstart = () => {
        gorusmeBilgi.textContent = "Dinliyorum… Bitirince mikrofon düğmesine tekrar dokunun.";
    };
    d.k.onresult = o => {
        if (gorusmeDinleme !== d) return;
        d.parcalar = Array.from(o.results, r => String(r[0]?.transcript || "").trim());
        goster();
    };
    d.k.onerror = o => {
        if (gorusmeDinleme !== d) return;
        d.hata = true;
        gorusmeBilgi.textContent = (SES_HATA[o.error] || ("Ses hatası: " + o.error)) + " Metin korundu; devam etmek için Konuş düğmesine dokunun.";
        bitir();
    };
    d.k.onend = () => {
        if (gorusmeDinleme !== d) return;
        bitir();
        if (!d.hata) gorusmeBilgi.textContent = d.durduruldu
            ? "Dinleme bitti. Metni kontrol edip Analiz et düğmesine basın."
            : "Tarayıcı dinlemeyi bitirdi. Metin korundu; devam etmek için Konuş düğmesine tekrar dokunun.";
    };
    gorusmeMikrofon.textContent = "⏹ Dinlemeyi bitir";
    gorusmeMikrofon.setAttribute("aria-pressed", "true");
    eleman("gorusme-gonder").disabled = true;
    eleman("gorusme-yeni").disabled = true;
    gorusmeBilgi.textContent = "Mikrofon açılıyor…";
    try { d.k.start(); } catch (e) { bitir(); gorusmeBilgi.textContent = "Mikrofon başlatılamadı. Tekrar dokunun veya klavye diktesini kullanın."; }
});
gorusmeCiz();

// ---------------- Tam mobil yönetim (V2 Aşama 7): tek komut alanı → doğru bulut akışı ----------------
// Yerel, açıklanabilir yorum: "durdur", "devam et", "revize et: …", site/ürün üretimi, uygulama/yazılım; diğerleri genel görev.
// Maliyetli veya yayın yapan işlemler (üretim, revizyon, uygulama) onay ister; durum/iptal anında.
// Salt okunur yönetim sorgusu: araştırma/üretim kuyruğuna gönderilmez.
function sistemSorgusu(metin) {
    const k = String(metin || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/\s+/g, " ").trim();
    return /^(?:sistem(?:in)? durumu(?:nu)?(?:$|[\s.!?,:])|hangi yapay zekalara erisebiliyorsun(?:$|[\s.!?,:])|yapay zeka(?:larin)? baglanti(?:lari)? durum(?:u|unu|larini)(?:$|[\s.!?,:])|kota durumu(?:nu)?(?:$|[\s.!?,:]))/.test(k);
}
async function sistemDurumu(belirtec) {
    const sonModel = [...gorusmeYukle().turlar].reverse().find(t => t.veri?.saglayici);
    const bilinmeyen = (sonModel ? "Son başarılı görüşme modeli: " + sonModel.veri.saglayici + ". " : "") + "Claude, Gemini ve Codex canlı bağlantıları/kotaları bu sorguda ölçülmedi; durumları doğrulanmadı.";
    if (!belirtec) return "GitHub: cihaz bağlı değil. " + bilinmeyen + " Yeni görev başlatılmadı.";
    try {
        const veri = await (await github("/runs?per_page=10", belirtec)).json();
        if (!Array.isArray(veri.workflow_runs)) throw new Error("Geçersiz durum verisi");
        const aktif = veri.workflow_runs.filter(r => ["queued", "in_progress", "waiting", "pending", "requested"].includes(r.status)).length;
        const son = veri.workflow_runs[0];
        return "GitHub: erişim doğrulandı. Son " + veri.workflow_runs.length + " çalıştırmada " + aktif + " aktif/bekleyen görev."
            + (son ? " Son çalıştırma: " + String(son.status || "bilinmiyor") + (son.conclusion ? " / " + String(son.conclusion) : "") + "." : "")
            + " " + bilinmeyen + " Yeni görev başlatılmadı.";
    } catch {
        return "GitHub: erişim doğrulanamadı. " + bilinmeyen + " Yeni görev başlatılmadı.";
    }
}
function komutYorumla(metin) {
    const k = String(metin || "").toLocaleLowerCase("tr").trim();
    const kisa = k.replace(/[.!?]/g, "").trim();
    if (sistemSorgusu(metin)) return {tur: "sistem-durumu"};
    if (/^(durdur|iptal( et)?|üretimi durdur|görevi durdur|son üretimi durdur)$/.test(kisa)) return {tur: "durdur"};
    if (/^(devam( et)?|kaldığı yerden devam( et)?|üretime devam( et)?|şimdi dene)$/.test(kisa)) return {tur: "devam"};
    if (/^(durum|son durum|görev durumu|son üretim|üretim durumu)$/.test(kisa)) return {tur: "durum"};
    const rev = k.match(/^(?:revize et|revizyon|düzelt|güncelle|değiştir)(?:\s+([a-z0-9-]{2,40}))?\s*[:\-–]\s*([\s\S]{8,1500})$/);
    if (rev) return {tur: "revizyon", slug: rev[1] || null, talimat: metin.slice(metin.length - rev[2].length).trim()};
    // Mevcut hatlar korunur: demo/sunum/teklif/müşteri/araştırma içeren talepler genel görev hattına gider (yalnızca açık üretim istekleri yönlenir)
    if (/^(gerçek uygulama geliştir|gerçek yazılım üret|çalışan yazılım oluştur)\s*[:：]/.test(k)) return {tur: "uygulama", talep: metin.trim()};
    const baska = /(demo|sunum|teklif|müşteri|araştır|karşılaştır|incele|analiz|rapor)/.test(k);
    if (!baska && /(uygulama|yazılım|backend|api|crm)\S*\s+(?:\S+\s+){0,2}(geliştir|yaz|yap|oluştur|kur)/.test(k)) return {tur: "uygulama", talep: metin.trim()};
    if (!baska && /(web sitesi|site|landing|açılış sayfası)\S*\s+(?:\S+\s+){0,2}(yap|üret|oluştur|tasarla|geliştir)|^ürün üret/.test(k)) return {tur: "urun", talep: metin.trim()};
    return {tur: "genel"};
}
const KOMUT_AD = {durdur: "Son üretimi durdur", devam: "Beklemedeki üretime devam", durum: "Son üretim durumu", revizyon: "Yayındaki ürünü revize et",
                  uygulama: "Gerçek uygulama geliştir (FastAPI + SQLite, testli)", urun: "Bulutta site/ürün üret ve yayımla", genel: "Araştırma / analiz görevi"};
function yeniKod() { return "UR-" + Array.from(crypto.getRandomValues(new Uint8Array(4)), x => x.toString(16).padStart(2, "0")).join(""); }
async function sonUretim() {
    const son = uretimKayitlari()[0];
    if (!son) throw new Error("Henüz bu cihazdan başlatılmış üretim yok.");
    return {son, d: await uretimDurumuOku(son.kod)};
}
async function komutCalistir(y, belirtec) {
    const durum = eleman("durum");
    if (["durum", "durdur", "devam"].includes(y.tur)) {
        const son = sonOzelGorev();
        if (son && son.zaman > (uretimKayitlari()[0]?.zaman || 0)) {
            return ozelGorevKomutu(son, y.tur, belirtec);
        }
    }
    if (y.tur === "durum") { const {son, d} = await sonUretim(); gezin("urun-uret"); uretimCiz(eleman("uretim-durum"), d, null); return (d?.urun?.ad || son.kod) + ": " + (DURUM_AD[d?.durum] || "durum kaydı yok"); }
    if (y.tur === "durdur") {
        const {son, d} = await sonUretim();
        if (!son.calistirma) throw new Error("Son üretimin çalıştırma numarası yok; GitHub Actions ekranından durdurun.");
        const is = await (await github("/runs/" + son.calistirma, belirtec)).json();
        if (is.status === "completed") {
            if (d?.durum !== "beklemede" || !calistirmaKodu.test(String(d.calistirma || ""))) {
                return son.kod + " zaten bitmiş (" + is.conclusion + ").";
            }
            await github("/workflows/uretim.yml/dispatches", belirtec,
                {ref: "main", inputs: {devam_calistirma: String(d.calistirma), iptal: true}});
            return son.kod + " için kuyruk iptali istendi.";
        }
        await github("/runs/" + son.calistirma + "/cancel", belirtec, {});
        return son.kod + " için durdurma isteği gönderildi. Kesilen çalıştırmanın durumunu GitHub’dan kontrol edin.";
    }
    if (y.tur === "devam") {
        const {son, d} = await sonUretim();
        if (d?.durum !== "beklemede" || !/^\d{1,20}$/.test(String(d.calistirma || ""))) throw new Error("Son üretim beklemede değil (" + (DURUM_AD[d?.durum] || "durum yok") + "); devam edilecek ara kayıt yok.");
        const yeniden = Date.parse(d.yeniden_deneme);
        if (Number.isFinite(yeniden) && yeniden > Date.now()) {
            return "Yeniden deneme zamanı: " + new Date(yeniden).toLocaleString("tr-TR");
        }
        const cevap = await github("/workflows/uretim.yml/dispatches", belirtec, {ref: "main", inputs: {devam_calistirma: String(d.calistirma)}});
        const numara = String((await cevap.json().catch(() => ({}))).workflow_run_id || "");
        uretimKaydet({...son, calistirma: calistirmaKodu.test(numara) ? numara : son.calistirma, zaman: Date.now()});
        gezin("urun-uret"); uretimIzle(uretimKayitlari()[0], belirtec);
        return son.kod + " kaldığı aşamadan devam ediyor.";
    }
    if (!confirm(KOMUT_AD[y.tur] + "?\n\nBu işlem bulutta model kullanır" + (y.tur === "uygulama" ? "." : " ve sonucu herkese açık demo adresinde yayımlar (kurgusal içerik).") + " Onaylıyor musunuz?")) return "İptal edildi.";
    if (y.tur === "revizyon") {
        let slug = y.slug;
        if (!slug) { const {d} = await sonUretim(); slug = d?.urun?.slug; }
        if (!/^[a-z0-9-]{2,40}$/.test(String(slug || ""))) throw new Error("Revize edilecek ürün bulunamadı. 'revize et urun-adi: talimat' biçimini kullanın.");
        const kod = yeniKod();
        const paket = await istekPaketi({kip: "revizyon", slug, talimat: y.talimat, kod}, belirtec, null);
        const cevap = await github("/workflows/uretim.yml/dispatches", belirtec, {ref: "main", inputs: {paket}});
        const numara = String((await cevap.json().catch(() => ({}))).workflow_run_id || "");
        const kayit = {kod, calistirma: calistirmaKodu.test(numara) ? numara : null, zaman: Date.now(), revizyon: slug};
        uretimKaydet(kayit); gezin("urun-uret"); uretimIzle(kayit, belirtec);
        return slug + " revizyonu başladı (" + kod + "). Kalite kapısından geçerse aynı adreste güncellenir.";
    }
    if (y.tur === "urun") {
        eleman("uretim-talep").value = y.talep.slice(0, 1500); gezin("urun-uret");
        setTimeout(() => eleman("uretim-baslat").click(), 0);   // işlem kilidi açıldıktan sonra (onay zaten alındı)
        return "Ürün üretimi başlatılıyor.";
    }
    if (y.tur === "uygulama") {
        const kod = yeniKod();
        const paket = await istekPaketi({kip: "uygulama", talep: y.talep.slice(0, 1500), kod}, belirtec, null);
        const cevap = await github("/workflows/uygulama.yml/dispatches", belirtec, {ref: "main", inputs: {paket}});
        const numara = String((await cevap.json().catch(() => ({}))).workflow_run_id || "");
        localStorage.setItem("ajans-son-uygulama", JSON.stringify({kod, calistirma: numara, zaman: Date.now()}));
        eleman("uygulama-kontrol").hidden = !calistirmaKodu.test(numara);
        eleman("uygulama-paket").hidden = true;
        durum.textContent = "Uygulama bulutta geliştiriliyor: kod yazılır, ayrı makinede gerçekten çalıştırılıp test edilir (≥90/100 hedef).";
        return "Uygulama görevi başladı" + (calistirmaKodu.test(numara) ? " (çalıştırma " + numara + ")" : "") + ". Sonuç ve ekran ön izlemesi: Teslimatlar bölümünde. Canlı adres için barındırma gerekir.";
    }
    return null;
}


function sonOzelGorev() {
    return ["uygulama", "arastirma"].map(tur => {
        try {
            const kayit = JSON.parse(localStorage.getItem("ajans-son-" + tur) || "null");
            if (kayit && calistirmaKodu.test(String(kayit.calistirma))) return {...kayit, tur};
        } catch {}
        return null;
    }).filter(Boolean).sort((a, b) => b.zaman - a.zaman)[0];
}

async function ozelGorevKomutu(son, komut, belirtec) {
    const rota = "/runs/" + son.calistirma;
    const akis = son.tur === "uygulama" ? "uygulama" : "mobil";
    const is = await (await github(rota, belirtec)).json();
    if (is.path?.split("@")[0] !== ".github/workflows/" + akis + ".yml" || is.event !== "workflow_dispatch") {
        throw new Error("Son kayıt doğrulanamadı.");
    }
    if (is.status !== "completed") {
        if (son.tur === "uygulama" && komut === "durum") return uygulamaDurumu(belirtec);
        if (komut === "durdur") {
            await github(rota + "/cancel", belirtec, {});
            return "Görev için durdurma isteği gönderildi.";
        }
        return is.status === "in_progress" ? "Görev çalışıyor." : "Görev kuyrukta.";
    }
    if (is.conclusion === "cancelled") return "Görev iptal edildi.";

    const liste = await (await github(rota + "/artifacts", belirtec)).json();
    const onEk = akis === "mobil" ? ["mobil"] : ["uygulama-onar", "uygulama-kod"];
    const oz = onEk.map(ad => liste.artifacts.find(a => !a.expired && calistirmaKodu.test(String(a.id)) &&
        a.name === ad + "-durum-" + is.run_attempt)).find(Boolean);
    let d = oz ? JSON.parse(decoder.decode(await githubPaketi(
        await github("/artifacts/" + oz.id + "/zip", belirtec, null, true)))) : null;
    if (son.tur === "uygulama" && d?.durum === "tamamlandi") d = null;
    if (son.tur === "uygulama" && komut === "devam" && !d) {
        const sonuc = liste.artifacts.find(a => a.name === "uygulama-durum" && !a.expired &&
            calistirmaKodu.test(String(a.id)));
        if (sonuc) {
            d = JSON.parse(decoder.decode(await githubPaketi(
                await github("/artifacts/" + sonuc.id + "/zip", belirtec, null, true))));
        }
    }
    if (is.conclusion === "failure" && (komut === "devam" || komut === "durum")) {
        // İş akışındaki aynı kontrol, Actions ekranından verilen tekrarlar için de geçerlidir.
        const iptaller = await (await github("/workflows/gorev-iptal.yml/runs?status=success&branch=main&per_page=100", belirtec)).json();
        if (iptaller.workflow_runs?.some(k => k.display_title === "Görev iptali " + son.calistirma)) {
            return "Görev iptal edildi.";
        }
    }
    if (komut === "durdur") {
        if (is.conclusion !== "failure") return "Görev çalıştırması sona erdi (" + is.conclusion + ").";
        await github("/workflows/gorev-iptal.yml/dispatches", belirtec, {ref: "main", inputs: {calistirma: String(son.calistirma)}});
        return "Bekleyen görev için iptal isteği gönderildi.";
    }
    if (komut === "durum") {
        if (son.tur === "uygulama" && (!d || is.conclusion === "success" || d.durum === "tamamlandi")) return uygulamaDurumu(belirtec);
        return (DURUM_AD[d?.durum] || d?.durum || is.conclusion || "Durum doğrulanamadı") +
            (d?.asama ? " · Aşama: " + d.asama : "") +
            (d?.durum === "beklemede" && d.yeniden ? " · Otomatik kuyruk en erken: " + new Date(d.yeniden * 1000).toLocaleString("tr-TR") : "");
    }
    if (is.conclusion !== "failure" || is.run_attempt >= 4 || (d && d.durum !== "beklemede")) {
        return "Yeniden denenebilir güncel bir ara kayıt bulunamadı.";
    }
    if (d?.yeniden * 1000 > Date.now()) return "Otomatik kuyruğun en erken yeniden deneme zamanı: " + new Date(d.yeniden * 1000).toLocaleString("tr-TR");
    await github(rota + "/rerun-failed-jobs", belirtec, {});
    return "Aynı çalıştırmanın eksik aşamalarına devam isteği gönderildi.";
}

async function uygulamaDurumu(belirtec) {
    const kayit = JSON.parse(localStorage.getItem("ajans-son-uygulama") || "null");
    const no = String(kayit?.calistirma || "");
    const paket = eleman("uygulama-paket");
    paket.hidden = true;
    if (!calistirmaKodu.test(no)) throw new Error("Bu cihazda uygulama çalıştırması bulunamadı.");
    const is = await (await github("/runs/" + no, belirtec)).json();
    if (is.path?.split("@")[0] !== ".github/workflows/uygulama.yml" || is.event !== "workflow_dispatch") {
        throw new Error("Çalıştırma Ajans Uygulama’ya ait değil.");
    }
    if (is.status !== "completed") {
        return "Gerçek uygulama · " + (is.status === "in_progress" ? "Çalışıyor" : "Kuyrukta");
    }
    const liste = await (await github("/runs/" + no + "/artifacts", belirtec)).json();
    const bul = ad => liste.artifacts.find(a => a.name === ad && !a.expired && calistirmaKodu.test(String(a.id)));
    const cikti = bul("uygulama");
    if (cikti) {
        paket.href = "https://github.com/emre5528/AI-Dijital-Ajans/actions/runs/" + no + "/artifacts/" + cikti.id;
        paket.hidden = false;
        paket.href = "#teslimat/" + no;
        paket.removeAttribute("target");
        paket.textContent = "Teslimatı tarayıcıda aç";
    }
    const ozet = bul("uygulama-durum") || bul("uygulama-kod-durum");
    if (!ozet) {
        return is.conclusion === "cancelled" ? "Uygulama iptal edildi." :
            "Uygulama çalıştırması sona erdi. Doğrulanmış durum paketi bulunamadı (" + is.conclusion + ").";
    }
    const d = JSON.parse(decoder.decode(await githubPaketi(await github("/artifacts/" + ozet.id + "/zip", belirtec, null, true))));
    const durum = {tamamlandi: "Testleri geçti", eksik: "Test kapısını geçemedi", beklemede: "Erişim/kota bekliyor", basarisiz: "Başarısız"};
    const etiket = is.conclusion === "cancelled" ? "İptal edildi" :
        (is.conclusion !== "success" && d.durum === "tamamlandi" ? "Çalıştırma başarısız" : durum[d.durum] || "Durum doğrulanamadı");
    return ["Gerçek uygulama", etiket, Number.isFinite(d.puan) ? d.puan + "/100" : "",
        d.plan ? "Plan modeli: " + d.plan : "", d.kod ? "Kod modeli: " + d.kod : "",
        d.gecisler?.length ? "Geçiş: " + d.gecisler.join("; ") : "", d.hata || "",
        "Barındırma onay bekliyor"].filter(Boolean).join(" · ");
}

eleman("uygulama-kontrol").hidden = !localStorage.getItem("ajans-son-uygulama");
eleman("uygulama-kontrol").addEventListener("click", async () => {
    try {
        const kayit = JSON.parse(localStorage.getItem("ajans-son-uygulama") || "null");
        if (!calistirmaKodu.test(String(kayit?.calistirma || ""))) throw new Error("Uygulama çalıştırması bulunamadı.");
        eleman("durum").textContent = await ozelGorevKomutu({...kayit, tur: "uygulama"}, "durum", githubBelirteci());
    } catch (e) {
        eleman("durum").textContent = e.message;
    }
});

// Özel uygulama teslimatları: yalnız doğrulanmış run kimliği, özel Actions artefaktı,
// metin ve PNG. Üretilen uygulamanın HTML/JS kodu ajansın origin'inde çalıştırılmaz.
function teslimBaglanti(ad, href) {
    const a = yazi("a", ad, "dugme"); a.href = href; return a;
}
async function teslimBelirteci() {
    if (!oturumBelirteci && !eleman("github-token").value.trim()) await oturumuYukle();
    const t = oturumBelirteci || eleman("github-token").value.trim();
    if (!/^github_pat_[A-Za-z0-9_]+$/.test(t)) throw new Error("Özel teslimatları görmek için Ayarlar → Cihazı bağla.");
    return t;
}
const teslimArtefakt = (liste, ad) => liste.artifacts?.find(x => x.name === ad && !x.expired && calistirmaKodu.test(String(x.id)));
async function teslimJson(a, t) {
    return JSON.parse(decoder.decode(await githubPaketi(await github("/artifacts/" + a.id + "/zip", t, null, true))));
}
function teslimRunDogrula(is) {
    return is.path?.split("@")[0] === ".github/workflows/uygulama.yml" && is.head_branch === "main" &&
        is.event === "workflow_dispatch" && is.status === "completed" && is.conclusion === "success";
}
async function ozelTeslimatlar() {
    const kutu = eleman("ozel-teslim-liste");
    kutu.textContent = "Özel uygulamalar yükleniyor…";
    try {
        const t = await teslimBelirteci();
        const l = await (await github("/workflows/uygulama.yml/runs?branch=main&status=success&per_page=12", t)).json();
        const isler = (l.workflow_runs || []).filter(teslimRunDogrula).filter(is => calistirmaKodu.test(String(is.id)));
        kutu.replaceChildren();
        for (const is of isler) {
            const a = satir("Gerçek uygulama · " + is.id, String(is.created_at || "").slice(0, 10));
            a.append(teslimBaglanti("Teslimatı aç ↗", "#teslimat/" + is.id)); kutu.append(a);
            // Ad ve puan yoksa eski üretimlerde run numarası yeterli.
            try {
                const l = await (await github("/runs/" + is.id + "/artifacts", t)).json();
                const o = teslimArtefakt(l, "uygulama-durum");
                if (o) {
                    const d = await teslimJson(o, t);
                    a.querySelector("strong").textContent = (typeof d.ad === "string" ? d.ad.slice(0, 160) : "Gerçek uygulama · " + is.id);
                    if (Number.isFinite(d.puan)) a.querySelector("p").textContent += " · " + d.puan + "/100";
                }
            } catch {}
        }
        if (!isler.length) kutu.textContent = "Henüz tamamlanan özel uygulama yok.";
    } catch (e) {
        kutu.replaceChildren(yazi("p", e.message), teslimBaglanti("Cihazı bağla", "#ayarlar"));
    }
}
async function ozelTeslimAc(no) {
    const kutu = eleman("ozel-teslim-icerik");
    kutu.textContent = "Teslimat yükleniyor…";
    try {
        if (!calistirmaKodu.test(no)) throw new Error("Geçersiz teslimat numarası.");
        const t = await teslimBelirteci();
        const is = await (await github("/runs/" + no, t)).json();
        if (!teslimRunDogrula(is)) throw new Error("Başarılı, doğrulanmış uygulama teslimatı bulunamadı.");
        const liste = await (await github("/runs/" + no + "/artifacts", t)).json();
        const o = teslimArtefakt(liste, "uygulama-durum");
        const paket = teslimArtefakt(liste, "uygulama");
        if (!o) throw new Error("Teslimat özeti bulunamadı veya saklama süresi doldu.");
        const d = await teslimJson(o, t);
        if (d.durum !== "tamamlandi") throw new Error("Uygulama teslimat kapısını geçmedi.");
        kutu.replaceChildren();
        const kart = satir(typeof d.ad === "string" ? d.ad.slice(0, 160) : "Gerçek uygulama · " + no,
            (Number.isFinite(d.puan) ? "Kalite: " + d.puan + "/100 · " : "") + "Canlı adres: barındırma henüz yapılmadı.");
        if (typeof d.amac === "string") kart.append(yazi("p", d.amac.slice(0, 1200)));
        if (d.test && Number.isFinite(d.test.gecen)) kart.append(yazi("p", d.test.gecen + " test geçti · " + (d.test.kalan || 0) + " başarısız"));
        if (Array.isArray(d.kabul)) {
            const detay = document.createElement("details"), ul = document.createElement("ul");
            detay.append(yazi("summary", "Kabul testleri"));
            for (const k of d.kabul.slice(0, 30)) ul.append(yazi("li", (k.gecti === true ? "✓ " : "✗ ") + String(k.ad || "").slice(0, 200)));
            detay.append(ul); kart.append(detay);
        }
        const sonuc = teslimBaglanti("Test ve üretim kaydı ↗", "https://github.com/emre5528/AI-Dijital-Ajans/actions/runs/" + no);
        sonuc.target = "_blank"; sonuc.rel = "noopener noreferrer"; kart.append(sonuc);
        if (paket) {
            const a = teslimBaglanti("Kaynak kod (isteğe bağlı ZIP)", "https://github.com/emre5528/AI-Dijital-Ajans/actions/runs/" + no + "/artifacts/" + paket.id);
            a.target = "_blank"; a.rel = "noopener noreferrer"; kart.append(a);
        }
        kutu.append(kart);
        const gorunum = satir("Gerçek ekran ön izlemesi", "Örnek verilerle çalışan uygulamanın ekran görüntüleri; canlı kullanım değildir.");
        kutu.append(gorunum);
        let a = teslimArtefakt(liste, "uygulama-onizleme");
        let onceki = null;
        if (!a) {
            try {
                const l = await (await github("/workflows/uygulama-onizleme.yml/runs?branch=main&per_page=50", t)).json();
                onceki = (l.workflow_runs || []).find(x => x.display_title === "Ön izleme " + no && x.event === "workflow_dispatch" && calistirmaKodu.test(String(x.id)));
                if (onceki?.status === "completed" && onceki.conclusion === "success") {
                    const l = await (await github("/runs/" + onceki.id + "/artifacts", t)).json();
                    a = teslimArtefakt(l, "uygulama-onizleme");
                }
            } catch (e) { gorunum.append(yazi("p", "Ön izleme geçmişi alınamadı: " + e.message)); return; }
        }
        if (a) {
            const p = await teslimJson(a, t);
            if (p.surum !== 1 || p.tur !== "gercek_ekran_goruntusu" || p.canli !== false || !Array.isArray(p.ekranlar)) throw new Error("Ön izleme biçimi geçersiz.");
            if (typeof p.ad === "string") kart.querySelector("strong").textContent = p.ad.slice(0, 160);
            let n = 0;
            for (const s of p.ekranlar.slice(0, 9)) {
                if (typeof s.png !== "string" || s.png.length > 700000 || !/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(s.png)) continue;
                const f = document.createElement("figure"), img = document.createElement("img");
                const ad = String(s.ad || "Ekran").slice(0, 100);
                img.alt = ad; img.loading = "lazy"; img.style.cssText = "width:100%;max-width:430px;height:auto;border-radius:8px"; img.src = "data:image/png;base64," + s.png;
                f.style.margin = "12px 0"; f.append(yazi("figcaption", ad), img); gorunum.append(f); n++;
            }
            if (!n) gorunum.append(yazi("p", "Doğrulanabilir ekran görüntüsü bulunamadı."));
        } else if (onceki && onceki.status !== "completed") {
            gorunum.append(yazi("p", "Ön izleme hazırlanıyor."), dugme("Durumu yenile", () => ozelTeslimAc(no)));
        } else {
            const dug = dugme("Ekran ön izlemesini oluştur", async () => {
                if (!confirm("Mevcut kaynak koddan örnek ekran görüntüsü hazırlanacak. Model kotası kullanılmaz; GitHub Actions süresi kullanılır. Onaylıyor musunuz?")) return;
                dug.disabled = true;
                try {
                    await github("/workflows/uygulama-onizleme.yml/dispatches", t, {ref:"main", inputs:{kaynak_calistirma:no}});
                    gorunum.append(yazi("p", "Ön izleme isteği gönderildi."), dugme("Durumu yenile", () => ozelTeslimAc(no)));
                } catch (e) { gorunum.append(yazi("p", e.message)); dug.disabled = false; }
            });
            gorunum.append(yazi("p", "Bu üretimin ekran paketi henüz yok."), dug);
        }
    } catch (e) {
        kutu.replaceChildren(yazi("p", e.message), teslimBaglanti("Cihazı bağla", "#ayarlar"));
    }
}

rota();
