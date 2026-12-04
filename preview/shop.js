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

    root.HomamaShop = {
        mapProduct: mapProduct, mapProducts: mapProducts, mapSettings: mapSettings,
        canBuy: canBuy, restoreCart: restoreCart, MAX_QTY: MAX_QTY
    };
})(typeof window !== 'undefined' ? window : globalThis);
