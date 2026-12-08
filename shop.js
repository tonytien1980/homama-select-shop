// 新前台的資料轉換和購物車規則（不碰畫面，方便測試）。
// 資料來源：apps/public-api 回傳的 { status, products, settings }。
(function (root) {
    var SOLD_OUT = '暫時缺貨';
    var MAX_QTY = 99;

    function text(v) { return v == null ? '' : String(v).trim(); }

    // 把前台接口的中文欄位轉成頁面用的欄位。售價空白當成 0（顯示「時價」）。
    function mapProduct(p) {
        var price = typeof p['售價'] === 'number' ? p['售價'] : 0;
        var listPrice = typeof p['定價'] === 'number' ? p['定價'] : 0;
        return {
            id: text(p['商品編號']),
            cat: text(p['類別']),
            sub: text(p['小類別']),
            name: text(p['品名']),
            spec: text(p['規格']),
            portion: text(p['份量']),
            price: price,
            listPrice: listPrice > price && price > 0 ? listPrice : 0,
            brand: text(p['廠商']),
            intro: text(p['商品介紹']),
            cooking: text(p['料理方式']),
            storage: text(p['保存方式']),
            tag1: text(p['標籤1']), tag2: text(p['標籤2']), tag3: text(p['標籤3']),
            image: text(p['主圖']),
            images: [p['主圖'], p['輪播圖1'], p['輪播圖2'], p['輪播圖3'], p['輪播圖4']].map(text).filter(Boolean),
            soldOut: text(p['商品狀態']) === SOLD_OUT,
            order: typeof p['排序'] === 'number' ? p['排序'] : Infinity
        };
    }

    // 依排序由小到大；沒有排序的放最後，同排序保持原順序。
    function mapProducts(list) {
        return (list || [])
            .map(function (p, i) { var m = mapProduct(p); m._i = i; return m; })
            .filter(function (m) { return m.id && m.name; })
            .sort(function (a, b) { return (a.order - b.order) || (a._i - b._i); })
            .map(function (m) { delete m._i; return m; });
    }

    // 公開設定的中文名稱 → 頁面用的名稱。類別圖_X → cat_img_X。
    var SETTING_KEYS = {
        '店名': 'brand_name', 'Logo': 'brand_logo', '歡迎標題': 'welcome_title',
        '歡迎說明': 'welcome_desc', '公告': 'bulletin_text', '預設商品圖': 'default_prod_img'
    };
    function mapSettings(s) {
        var out = {};
        Object.keys(s || {}).forEach(function (k) {
            var v = text(s[k]);
            if (SETTING_KEYS[k]) out[SETTING_KEYS[k]] = v;
            else if (k.indexOf('類別圖_') === 0) out['cat_img_' + k.slice(4)] = v;
        });
        return out;
    }

    // 商品清單用的小圖：images/products/X.webp → images/products/small/X.webp（由 make-small-photos.sh 產生）。其他網址照原樣。
    function smallPhoto(url) { return url.replace(/(\/images\/products\/)([^\/]+\.webp)$/, '$1small/$2'); }
    // 商品詳情的大圖還沒到之前，先墊著清單已經載好的小圖。
    function photoUnder(url) { return { background: 'center / contain no-repeat url("' + smallPhoto(url) + '")' }; }

    function canBuy(item) { return !!item && !item.soldOut && item.price > 0; }

    // 從手機存的購物車還原：只留還買得到的商品，數量限 1～99 的整數。
    function restoreCart(saved, products) {
        var byId = {};
        (products || []).forEach(function (p) { byId[p.id] = p; });
        var out = {};
        if (!saved || typeof saved !== 'object') return out;
        Object.keys(saved).forEach(function (id) {
            var qty = Math.floor(Number(saved[id]));
            if (canBuy(byId[id]) && qty > 0) out[id] = Math.min(qty, MAX_QTY);
        });
        return out;
    }

    // ===== 下單（送到 apps/order-intake 收單程式）=====

    // 送出的內容：只有商品編號和數量，價格由收單程式從營業機密重新取。
    function orderBody(customer, cart, requestId) {
        return {
            requestId: requestId,
            name: text(customer.name), phone: text(customer.phone), address: text(customer.address),
            items: Object.keys(cart).map(function (id) { return { id: id, qty: cart[id] }; })
        };
    }

    // 這支手機記住的訂單：最新的在前面，同一張只留一筆，最多 20 筆。
    var MAX_SAVED_ORDERS = 20;
    function rememberOrder(list, rec) {
        var rest = (Array.isArray(list) ? list : []).filter(function (r) {
            return r && typeof r === 'object' && r.no && r.code && r.no !== rec.no;
        });
        return [rec].concat(rest).slice(0, MAX_SAVED_ORDERS);
    }

    // 查單連結：這一頁的網址加上 ?order=…&code=…（原本的查詢參數和 # 拿掉）。
    function orderLink(pageUrl, no, code) {
        return String(pageUrl).split(/[?#]/)[0] + '?order=' + encodeURIComponent(no) + '&code=' + encodeURIComponent(code);
    }
    function readOrderLink(search) {
        var p = {};
        String(search || '').replace(/^\?/, '').split('&').forEach(function (kv) {
            var i = kv.indexOf('=');
            if (i > 0) p[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' '));
        });
        return p.order && p.code ? { no: p.order, code: p.code } : null;
    }

    function orderStatus(o) {
        if (o['訂單狀態'] === '已取消') return '已取消';
        return [o['送貨狀態'], o['收款狀態']].filter(Boolean).join('・');
    }

    function money(n) { return '$' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

    // 選用的 LINE 訊息：訂單已經存好，這則只是讓何媽媽多一個提醒。
    function lineOrderText(order, name, link) {
        return '何媽媽您好，我在網站下了訂單\n訂購人：' + name + '\n訂單編號：' + order['訂單編號'] +
            '\n應付金額：' + money(order['應收金額']) + '\n查看訂單：' + link;
    }

    // ===== 辦公室團購（group.html）=====
    // 規則在 apps/order-intake/src/Groups.gs，這裡只算畫面要顯示的。saved 是收單程式回傳的那一袋，還沒送出過就是 null。

    function readGroupCode(hash) {
        var m = /[#&]g=([0-9a-f]{32})(?:&|$)/.exec(String(hash || ''));
        return m ? m[1] : '';
    }
    function findById(list, id) { return (list || []).filter(function (x) { return x.id === id; })[0]; }

    function bagQty(saved) {
        var out = {};
        (saved ? saved.items : []).forEach(function (it) { if (it['數量'] > 0) out[it.id] = it['數量']; });
        return out;
    }
    // 已經在袋子裡的照原本的單價；商品下架了也還看得到。
    function bagLines(qty, saved, products) {
        return Object.keys(qty).map(function (id) {
            var old = saved && findById(saved.items, id), p = findById(products, id);
            if (!old && !p) return null;
            var price = old ? old['單價'] : p.price;
            return { id: id, name: old ? old['品名'] : p.name, spec: old ? old['規格'] : p.spec, qty: qty[id], price: price, subtotal: price * qty[id] };
        }).filter(Boolean);
    }
    // 這樣商品最多能放幾個：後來缺貨的，最多到原本送出的數量。
    function bagLimit(id, saved, products) {
        return canBuy(findById(products, id)) ? MAX_QTY : (bagQty(saved)[id] || 0);
    }
    function topProducts(counts, products, n) {
        return (products || []).filter(function (p) { return counts[p.id] > 0; })
            .sort(function (a, b) { return counts[b.id] - counts[a.id]; }).slice(0, n);
    }
    // 窗口打勾時記下收了多少；之後何媽媽調整金額，就看得出要退或還差多少。
    function paidText(paid, total) {
        if (paid == null) return '還沒付';
        if (paid === total) return '已付';
        return '已付 ' + money(paid) + '，' + (paid > total ? '要退 ' + money(paid - total) : '還差 ' + money(total - paid));
    }

    root.HomamaShop = {
        readGroupCode: readGroupCode, bagQty: bagQty, bagLines: bagLines, bagLimit: bagLimit, topProducts: topProducts, paidText: paidText,
        mapProduct: mapProduct, mapProducts: mapProducts, mapSettings: mapSettings,
        smallPhoto: smallPhoto, photoUnder: photoUnder,
        canBuy: canBuy, restoreCart: restoreCart, MAX_QTY: MAX_QTY,
        orderBody: orderBody, rememberOrder: rememberOrder, orderLink: orderLink, readOrderLink: readOrderLink,
        orderStatus: orderStatus, money: money, lineOrderText: lineOrderText
    };
})(typeof window !== 'undefined' ? window : globalThis);
