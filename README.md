# DolapList

Buzdolabındaki ürünlerin son kullanma tarihini (SKT) takip eden, süresi yaklaşan veya biten ürünleri tek tıkla reyonlara göre gruplanmış market sepetine aktaran ve alışveriş sonrası alınanları yeni SKT tarihleriyle tekrar dolaba kaydeden çevrimdışı (offline-first) web uygulaması.

Canlı demo: https://fierpell.github.io/dolaplist/

## Özellikler

- **SKT aciliyet sıralaması:** Tarihi geçmiş, 0-3 gün kritik, 4-7 gün yaklaşan ve taze ürünleri otomatik ayırır ve en acil ürünleri en üstte gösterir.
- **Akıllı markete aktarma:** Süresi dolmak üzere olan veya miktarı azalan ürünleri tek tıkla market listesine taşır; listede zaten olan ürünleri tekrar eklemek yerine miktarını birleştirir.
- **Reyon bazlı market sepeti:** Markette reyonlar arasında geri dönmemek için alışveriş listesini kategorilere göre gruplar, ilerleme çubuğu gösterir ve WhatsApp/mesaj uyumlu düz metin olarak kopyalanabilir.
- **Alışverişi tamamla -> Dolaba aktar:** Sepete atılan ürünleri tek ekrandan yeni SKT tarihlerini girerek doğrudan buzdolabı envanterine aktarır.
- **Satır içi düzenleme & tek tıkla dondur (V2):** Ekli ürünün adını, miktarını, kategorisini veya SKT'sini kart içinden anında düzenleyebilir, artan ürünleri tek tıkla dondurucuya (+30 gün) taşıyabilirsin.
- **Akıllı reyon tahmini & Geri Al (V2):** Ürün adını yazarken Türkçe/İngilizce anahtar kelimelere göre reyonu ve varsayılan raf ömrünü otomatik seçer; yanlışlıkla silinen ürünler toast içindeki **Geri Al** butonuyla veya `Ctrl+Z` ile tek hamlede kurtarılır.
- **Çevrimdışı PWA & tam mahremiyet:** `manifest.webmanifest` ve Service Worker ile telefona kurulup internetsiz çalışır; harici paket veya sunucu veritabanı gerektirmez, tüm veriler tarayıcıda (`localStorage`) kalır ve JSON ile yedeklenebilir.

## Çalıştırma ve Test

Node.js 20+ yeterlidir (`npm install` gerekmez):

```bash
npm test
npm run dev
```

Yerel önizleme varsayılan olarak `http://127.0.0.1:4177` adresinde açılır.
