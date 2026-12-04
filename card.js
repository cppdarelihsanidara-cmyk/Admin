/* card.js — بطاقة منخرط رسمية (85.6 × 54 مم أفقية) بدقة 300 dpi على Canvas.
   التصميم المؤسسي المعتمد (ثنائي المنطقة): شريط كحلي أيمن مع الشعار وعنوان «بطاقة منخرط / MEMBER CARD»،
   وقسم أيسر أبيض لؤلؤي بنقش هندسي خفيف، ترويسة المركز، الاسم واللقب، 3 بطاقات معلومات،
   بيانات الدخول إلى فضاء الأولياء، ورمز QR ديناميكي مؤطّر، مع شريط تذييل كحلي «دار الإحسان | العطف - غرداية». */
(function (root) {
  'use strict';

  var W = 1011, H = 638;
  var NAVY = '#14264C', NAVY_LIGHT = '#1E3A5F', GOLD = '#D4AF37', GOLD_LIGHT = '#E8C56B', INK = '#0F172A', WHITE = '#FFFFFF';
  var FONT = '"IBM Plex Sans Arabic", "Cairo", "Tajawal", "Segoe UI", Tahoma, sans-serif';

  function dateLabel(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : (String(iso || '').trim() || '—');
  }

  function memberLabel(n) {
    var s = n == null ? '' : String(n).trim();
    s = s.replace(/^N°\s*/i, '').trim();
    return s || '—';
  }

  function disabilityCode(raw) {
    var s = String(raw || '').trim();
    if (!s) return '—';
    var upper = s.toUpperCase();
    if (/\bTSA\b/.test(upper) || s.indexOf('توحد') >= 0) return 'TSA';
    if (/T\.?\s*21/.test(upper) || s.indexOf('داون') >= 0) return 'T21';
    if (/R\.?\s*M\.?/.test(upper) || s.indexOf('تأخر ذهني') >= 0) return 'R.M';
    if (s.indexOf('متعدد') >= 0) return 'POLY';
    if (s.indexOf('دراسي') >= 0) return 'TD';
    return s.length <= 10 ? s : s.slice(0, 10);
  }

  function loadImage(src) {
    return new Promise(function (res) {
      var img = new Image();
      img.onload = function () { res(img); };
      img.onerror = function () { res(null); };
      img.src = src;
    });
  }

  function fitFont(ctx, text, weight, startPx, maxW) {
    var px = startPx;
    ctx.font = weight + ' ' + px + 'px ' + FONT;
    while (ctx.measureText(text).width > maxW && px > 16) {
      px -= 1;
      ctx.font = weight + ' ' + px + 'px ' + FONT;
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawQr(ctx, text, x, y, box) {
    ctx.fillStyle = WHITE;
    ctx.fillRect(x, y, box, box);
    if (root.DE_QR && typeof root.DE_QR.drawToCanvas === 'function') {
      try {
        var tempCanvas = (typeof document !== 'undefined') ? document.createElement('canvas') : null;
        if (tempCanvas) {
          root.DE_QR.drawToCanvas(tempCanvas, text, { size: box, margin: 4, dark: '#000000', light: '#ffffff' });
          ctx.drawImage(tempCanvas, x, y, box, box);
          return;
        }
      } catch (e1) {}
    }
    var enc = root.DEQR || (root.DE_QR && root.DE_QR.encode ? root.DE_QR : null);
    if (enc && typeof enc.encode === 'function') {
      try {
        var q = enc.encode(text), total = q.size + 8;
        var m = Math.floor(box / total), side = m * total;
        var ox = x + Math.floor((box - side) / 2), oy = y + Math.floor((box - side) / 2);
        ctx.fillStyle = '#000000';
        for (var r = 0; r < q.size; r++) for (var c = 0; c < q.size; c++) {
          if (q.dark(c, r)) ctx.fillRect(ox + (c + 4) * m, oy + (r + 4) * m, m, m);
        }
      } catch (e2) {}
    }
  }

  async function render(opts) {
    opts = opts || {};
    var url = String(opts.url || opts.qrUrl || '').trim();
    if (!url) throw new Error('رابط البطاقة مفقود.');

    if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
      try { await Promise.race([document.fonts.ready, new Promise(function (r) { setTimeout(r, 700); })]); } catch (e) {}
    }

    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');

    var logo = await loadImage(opts.logoUrl || 'logo-sq.png');
    if (!logo) logo = await loadImage('logo.png');

    // 1. Left pearl-white canvas background
    var bgGrad = ctx.createLinearGradient(0, 0, 720, H);
    bgGrad.addColorStop(0, '#F8FAFC');
    bgGrad.addColorStop(1, '#FFFFFF');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle geometric low-poly wireframe top-left
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1.2;
    var pts = [[0,0],[95,0],[185,0],[45,78],[140,86],[0,160],[92,188],[168,150],[0,275],[75,260]];
    var edges = [[0,3],[1,3],[1,4],[2,4],[3,4],[3,5],[3,6],[4,6],[4,7],[5,6],[6,7],[5,8],[6,8],[6,9],[8,9]];
    edges.forEach(function (e) {
      ctx.beginPath();
      ctx.moveTo(pts[e[0]][0], pts[e[0]][1]);
      ctx.lineTo(pts[e[1]][0], pts[e[1]][1]);
      ctx.stroke();
    });
    ctx.restore();

    // 2. Right Dark Navy Sidebar (x: 718..1011)
    ctx.fillStyle = NAVY;
    ctx.fillRect(718, 0, W - 718, H);

    // White circular crest at top of right sidebar
    var cx = 865, cy = 150, cr = 104;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = WHITE;
    ctx.beginPath();
    ctx.arc(cx, cy, cr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (logo && (logo.naturalWidth || logo.width)) {
      var lw = logo.naturalWidth || logo.width;
      var lh = logo.naturalHeight || logo.height || lw;
      var innerR = cr - 12;
      var maxBox = innerR * 1.88;
      var scale = Math.min(maxBox / lw, maxBox / lh);
      var dw = lw * scale;
      var dh = lh * scale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, cr - 5, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(logo, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.restore();
    }

    // Sidebar Title: بطاقة منخرط + gold line + MEMBER CARD
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = WHITE;
    ctx.font = '800 44px ' + FONT;
    ctx.fillText('بطاقة منخرط', cx, 368);

    ctx.fillStyle = GOLD;
    ctx.fillRect(746, 388, 238, 3);

    ctx.direction = 'ltr';
    ctx.fillStyle = GOLD_LIGHT;
    ctx.font = '700 23px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('MEMBER CARD', cx, 424);

    // 3. Left Content Top Header
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = NAVY;
    ctx.font = '800 35px ' + FONT;
    ctx.fillText('المركز النفسي البيداغوجي', 682, 66);

    ctx.fillStyle = NAVY_LIGHT;
    ctx.font = '700 22px ' + FONT;
    ctx.fillText('لذوي الاحتياجات الخاصة - دار الإحسان', 682, 102);

    ctx.fillStyle = NAVY;
    ctx.fillRect(42, 120, 640, 2);

    // 4. Student Name
    ctx.fillStyle = '#334155';
    ctx.font = '600 20px ' + FONT;
    ctx.fillText('الاسم واللقب', 682, 158);

    var fullName = String(opts.fullName || opts.full_name || opts.name || '—').trim();
    ctx.fillStyle = INK;
    fitFont(ctx, fullName, '800', 40, 632);
    ctx.fillText(fullName, 682, 210);

    // 5. Three Equal Outlined Info Boxes
    var regNo = memberLabel(opts.regNumber || opts.registration_number || opts.membership_no);
    var dobTxt = dateLabel(opts.birthDate || opts.birth_date || opts.dob);
    var disCode = disabilityCode(opts.disabilityType || opts.disability_type || opts.disability);

    var boxes = [
      { x: 486, w: 196, lbl: 'رقم التسجيل', val: regNo, ltr: true },
      { x: 264, w: 208, lbl: 'تاريخ الميلاد', val: dobTxt, ltr: true },
      { x: 42,  w: 208, lbl: 'نوع الإعاقة', val: disCode, ltr: true }
    ];
    boxes.forEach(function (b) {
      ctx.save();
      roundRect(ctx, b.x, 244, b.w, 84, 10);
      ctx.fillStyle = WHITE;
      ctx.fill();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();

      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillStyle = '#334155';
      ctx.font = '600 18px ' + FONT;
      ctx.fillText(b.lbl, b.x + b.w - 14, 274);

      ctx.direction = b.ltr ? 'ltr' : 'rtl';
      ctx.textAlign = 'right';
      ctx.fillStyle = INK;
      fitFont(ctx, b.val, '800', 26, b.w - 28);
      ctx.fillText(b.val, b.x + b.w - 14, 314);
    });

    // 6. Credentials Section (Right) & QR Frame (Left)
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1E293B';
    ctx.font = '700 20px ' + FONT;
    ctx.fillText('بيانات الدخول إلى فضاء الأولياء', 682, 368);

    var creds = [
      { y: 384, lbl: 'اسم المستخدم', val: String(opts.username || opts.parentUsername || '—').trim() },
      { y: 470, lbl: 'كلمة المرور', val: String(opts.password || opts.password_hint || opts.parentPassword || '—').trim() }
    ];
    creds.forEach(function (c) {
      ctx.save();
      roundRect(ctx, 214, c.y, 468, 74, 10);
      ctx.fillStyle = '#F1F5F9';
      ctx.fill();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      // Subtle darker right accent strip inside box
      ctx.fillStyle = '#94A3B8';
      ctx.fillRect(674, c.y + 4, 5, 66);
      ctx.restore();

      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillStyle = '#334155';
      ctx.font = '600 18px ' + FONT;
      ctx.fillText(c.lbl, 664, c.y + 27);

      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.fillStyle = INK;
      fitFont(ctx, c.val, '800', 26, 430);
      ctx.fillText(c.val, 228, c.y + 58);
    });

    // QR Code + Corner Frame + Caption
    var qx = 46, qy = 356, qs = 148;
    ctx.save();
    roundRect(ctx, qx - 4, qy - 4, qs + 8, qs + 8, 8);
    ctx.fillStyle = WHITE;
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    drawQr(ctx, url, qx + 2, qy + 2, qs - 4);

    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1E293B';
    ctx.font = '700 17.5px ' + FONT;
    ctx.fillText('امسح الرمز للدخول', qx + qs / 2, qy + qs + 28);
    ctx.fillStyle = '#475569';
    ctx.fillRect(qx, qy + qs + 38, qs, 1.5);

    // 7. Bottom Navy Footer Bar
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(0, 566, 718, 8);
    ctx.fillStyle = NAVY;
    ctx.fillRect(0, 574, 718, H - 574);

    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = WHITE;
    ctx.font = '700 22px ' + FONT;
    ctx.fillText('دار الإحسان | العطف - غرداية', 359, 614);

    var dataUrl = cv.toDataURL('image/jpeg', 0.94);
    var b64 = dataUrl.split(',')[1] || '';
    return { jpeg: dataUrl, url: dataUrl, rawBase64: b64, width: W, height: H };
  }

  function download(card, filename) {
    var a = document.createElement('a');
    a.href = (typeof card === 'string') ? card : (card && (card.url || card.jpeg));
    a.download = filename || 'card.jpg';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function toPdf(card) {
    if (!root.DE_PDF || typeof root.DE_PDF.fromJpeg !== 'function') throw new Error('مكوّن PDF غير محمّل.');
    return root.DE_PDF.fromJpeg(card.rawBase64 || String(card.jpeg || '').replace(/^data:image\/jpeg;base64,/, ''), card.width, card.height, { mmW: 85.6, mmH: 54 });
  }

  function printCard(cardUrl) {
    return new Promise(function (resolve, reject) {
      var w = window.open('', '_blank', 'width=520,height=380');
      if (!w) return reject(new Error('يرجى السماح بالنوافذ المنبثقة للطباعة.'));
      var doc = w.document;
      doc.open(); doc.close();
      doc.title = 'بطاقة منخرط — دار الإحسان';
      var st = doc.createElement('style');
      st.textContent = '@page{size:85.6mm 54mm;margin:0}body{margin:0;display:flex;align-items:center;justify-content:center;background:#fff}img{width:85.6mm;height:54mm;display:block}';
      doc.head.appendChild(st);
      var im = doc.createElement('img');
      im.onload = function () { setTimeout(function () { w.focus(); w.print(); resolve(true); }, 150); };
      im.onerror = function () { reject(new Error('تعذر تحميل صورة البطاقة للطباعة.')); };
      im.src = cardUrl;
      doc.body.appendChild(im);
    });
  }

  root.DECARD = { render: render, download: download, toPdf: toPdf, print: printCard, disabilityCode: disabilityCode };
})(window);
