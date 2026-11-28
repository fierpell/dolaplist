# DolapList

Buzdolabındaki ürünlerin son kullanma tarihini (SKT) takip eden, süresi yaklaşan veya biten ürünleri tek tıkla reyonlara göre gruplanmış market sepetine aktaran ve alışveriş sonrası alınanları yeni SKT tarihleriyle tekrar dolaba kaydeden çevrimdışı (offline-first) web uygulaması.

Canlı demo: https://fierpell.github.io/dolaplist/

## Özellikler

- **SKT aciliyet sıralaması:** Tarihi geçmiş, 0-3 gün kritik, 4-7 gün yaklaşan ve taze ürünleri otomatik ayırır ve en acil ürünleri en üstte gösterir.
- **Akıllı markete aktarma:** Süresi dolmak üzere olan veya miktarı azalan ürünleri tek tıkla market listesine taşır; listede zaten olan ürünleri tekrar eklemek yerine miktarını birleştirir.
- **Reyon bazlı market sepeti:** Markette reyonlar arasında geri dönmemek için alışveriş listesini kategorilere göre gruplar, ilerleme çubuğu gösterir ve WhatsApp/mesaj uyumlu düz metin olarak kopyalanabilir.
- **Alışverişi tamamla -> Dolaba aktar:** Sepete atılan ürünleri tek ekrandan yeni SKT tarihlerini girerek doğrudan buzdolabı envanterine aktarır.
- **Sıfır bağımlılık & tam mahremiyet:** Harici npm paketi veya sunucu veritabanı gerektirmez; tüm veriler yalnızca tarayıcıda (`localStorage`) saklanır ve JSON olarak yedeklenip geri yüklenebilir.

## Çalıştırma ve Test

Node.js 20+ yeterlidir (`npm install` gerekmez):

```bash
npm test
npm run dev
```

Yerel önizleme varsayılan olarak `http://127.0.0.1:4177` adresinde açılır.
