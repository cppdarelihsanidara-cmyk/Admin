/**
 * Dar El Ihsan — Evaluation Appointments Scheduler & WhatsApp Manager (v6)
 * Mounted inside existing `secAppts` without modifying any other module or DB table directly.
 * Excludes البستنة (Gardening) & التمهين (Vocational) from all selectors and auto-distribution.
 * Uses official WhatsApp Cloud API template "dah_evaluation_meeting" with 4 parameters.
 */
(function (root) {
  'use strict';

  var TEMPLATE_NAME = 'dah_evaluation_meeting';

  var EVAL_TYPES = [
    { key: 't1', label: 'تقييم الثلاثي الأول' },
    { key: 't2', label: 'تقييم الثلاثي الثاني' },
    { key: 't3', label: 'تقييم الثلاثي الثالث' },
    { key: 'annual', label: 'التقييم النهائي والحصيلة السنوية' }
  ];

  var APPT_STATUS_META = {
    draft:     { label: 'غير معتمد (مسودة)', bg: '#DBEAFE', color: '#1E3A8A', border: '#93C5FD' },
    approved:  { label: 'معتمد',             bg: '#DBEAFE', color: '#1E40AF', border: '#93C5FD' },
    sent:      { label: 'تم إرسال الدعوة',    bg: '#E0F2FE', color: '#0369A1', border: '#7DD3FC' },
    confirmed: { label: 'مؤكد من الولي',      bg: '#DCFCE7', color: '#166534', border: '#86EFAC' },
    cancelled: { label: 'ملغى',              bg: '#FEE2E2', color: '#991B1B', border: '#FCA5A5' }
  };

  var WA_STATUS_META = {
    not_sent:  { label: 'لم يتم الإرسال', bg: '#F1F5F9', color: '#475569' },
    sending:   { label: 'جارٍ الإرسال',    bg: '#DBEAFE', color: '#1E3A8A' },
    sent:      { label: 'تم الإرسال',      bg: '#DBEAFE', color: '#1E40AF' },
    delivered: { label: 'تم التسليم',      bg: '#E0F2FE', color: '#0369A1' },
    read:      { label: 'تمت القراءة',     bg: '#DCFCE7', color: '#166534' },
    failed:    { label: 'فشل الإرسال',     bg: '#FEE2E2', color: '#991B1B' }
  };

  var DAYS_AR = [
    { dow: 0, label: 'الأحد' },
    { dow: 1, label: 'الإثنين' },
    { dow: 2, label: 'الثلاثاء' },
    { dow: 3, label: 'الأربعاء' },
    { dow: 4, label: 'الخميس' }
  ];

  function getEvalTypeMeta(key) {
    for (var i = 0; i < EVAL_TYPES.length; i++) {
      if (EVAL_TYPES[i].key === key) return EVAL_TYPES[i];
    }
    return EVAL_TYPES[0];
  }

  function getStatusMeta(status) {
    return APPT_STATUS_META[status] || APPT_STATUS_META.draft;
  }

  function getWaStatusMeta(waStatus) {
    return WA_STATUS_META[waStatus] || WA_STATUS_META.not_sent;
  }

  /**
   * Mandatory business rule: strictly exclude البستنة (Gardening) & التمهين (Vocational)
   * from all section selection options and automatic appointment distribution.
   */
  function isExcludedSection(sec) {
    if (!sec) return true;
    var text = (String(sec.name || '') + ' ' + String(sec.slug || '') + ' ' + String(sec.branch_slug || '') + ' ' + String(sec.branch_name || '')).toLowerCase();
    var patterns = [
      'بستنة', 'البستنة', 'مزرعة', 'المزرعة', 'الفلاحية', 'الزراعة',
      'تمهين', 'التمهين', 'المساعدة على العمل', 'ورشات التأهيل',
      'farm', 'garden', 'vocational', 'work_aid'
    ];
    for (var i = 0; i < patterns.length; i++) {
      if (text.indexOf(patterns[i]) >= 0) return true;
    }
    return false;
  }

  function filterEligibleSections(sections) {
    return (sections || []).filter(function (s) { return !isExcludedSection(s); });
  }

  function timeToMin(hhmm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    if (!m) return 0;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  function minToTime(totalMin) {
    var h = Math.floor(totalMin / 60);
    var m = totalMin % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  function normalizeDZPhone(raw) {
    var digits = String(raw || '').replace(/[^\d]/g, '');
    if (!digits) return '';
    if (digits.indexOf('00213') === 0) digits = digits.slice(2);
    if (digits.indexOf('0') === 0 && digits.length === 10) digits = '213' + digits.slice(1);
    if (digits.indexOf('213') === 0 && digits.length === 12) return '+' + digits;
    if (digits.length === 9 && /^[567]/.test(digits)) return '+213' + digits;
    return digits.length >= 10 ? ('+' + digits) : '';
  }

  function formatDateDMY(isoDate) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || ''));
    return m ? (m[3] + '/' + m[2] + '/' + m[1]) : String(isoDate || '');
  }

  function expandMatchingDates(startIso, endIso, allowedDows) {
    var out = [];
    if (!startIso || !endIso) return out;
    var cur = new Date(startIso + 'T00:00:00');
    var end = new Date(endIso + 'T00:00:00');
    if (isNaN(cur.getTime()) || isNaN(end.getTime()) || cur > end) return out;
    var allowedSet = {};
    (allowedDows || [0, 1, 2, 3, 4]).forEach(function (d) { allowedSet[Number(d)] = true; });
    var guard = 0;
    while (cur <= end && guard < 180) {
      guard++;
      if (allowedSet[cur.getDay()]) {
        var y = cur.getFullYear();
        var mo = cur.getMonth() + 1;
        var da = cur.getDate();
        out.push(y + '-' + (mo < 10 ? '0' : '') + mo + '-' + (da < 10 ? '0' : '') + da);
      }
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  }

  function intervalsOverlap(s1, e1, s2, e2) {
    return s1 < e2 && s2 < e1;
  }

  function buildIdempotencyKey(programId, childId, evalType) {
    return 'dah_eval_' + String(programId || 'p0') + '_' + String(childId || 'c0') + '_' + String(evalType || 't1');
  }

  /**
   * Smart Auto-Distribution Engine
   * - Strictly excludes البستنة & التمهين
   * - Respects per-section custom windows, duration, break, daily cap, reception hours
   * - Avoids multi-child parent conflicts
   * - Prevents duplicate child scheduling in same program
   * - Returns { scheduled, unscheduled, summary }
   */
  function distributeMeetings(config, kids, sections, parents, parentChildren) {
    var eligibleSections = filterEligibleSections(sections);
    var eligibleSecMap = {};
    eligibleSections.forEach(function (s) { eligibleSecMap[String(s.id)] = s; });

    var selectedSecIds = (config.sectionIds || []).map(String).filter(function (id) {
      return !!eligibleSecMap[id];
    });
    var selectedSet = {};
    selectedSecIds.forEach(function (id) { selectedSet[id] = true; });

    // Parent lookup
    var parentMap = {};
    (parents || []).forEach(function (p) {
      if (p && p.user_id) parentMap[String(p.user_id)] = p;
      if (p && p.id) parentMap[String(p.id)] = p;
    });
    var childToParent = {};
    (parentChildren || []).forEach(function (pc) {
      if (pc && pc.child_id && pc.parent_id && !childToParent[String(pc.child_id)]) {
        childToParent[String(pc.child_id)] = parentMap[String(pc.parent_id)] || { id: pc.parent_id };
      }
    });

    // Target children (deduplicated by child.id, active only, in selected eligible sections)
    var seenChild = {};
    var targetKids = [];
    (kids || []).forEach(function (k) {
      if (!k || !k.id) return;
      var cid = String(k.id);
      if (seenChild[cid]) return;
      if (k.status && k.status !== 'active' && k.is_active === false) return;
      if (!selectedSet[String(k.section_id)]) return;
      seenChild[cid] = true;
      targetKids.push(k);
    });

    // Sort children by section then name for balanced distribution
    targetKids.sort(function (a, b) {
      var sa = String(a.section_id || '').localeCompare(String(b.section_id || ''));
      if (sa !== 0) return sa;
      return String(a.full_name || '').localeCompare(String(b.full_name || ''), 'ar');
    });

    var dates = expandMatchingDates(config.startDate, config.endDate, config.daysOfWeek || [0, 1, 2, 3, 4]);
    var durationMin = Math.max(5, parseInt(config.durationMin, 10) || 20);
    var breakMin = Math.max(0, parseInt(config.breakMin, 10) || 5);
    var maxPerDay = Math.max(1, parseInt(config.maxPerDay, 10) || 12);
    var defaultStart = timeToMin(config.startTime || '08:30');
    var defaultEnd = timeToMin(config.endTime || '13:30');
    var sectionOverrides = config.sectionOverrides || {};
    var programId = config.programId || ('prog_' + Date.now());
    var evalType = config.evalType || 't1';
    var evalLabel = getEvalTypeMeta(evalType).label;

    var dayBookings = {};   // date -> [{ start, end }]
    var parentBusy = {};    // parentKey + '|' + date -> [{ start, end }]
    var scheduled = [];
    var unscheduled = [];

    function findSlotForChild(kid) {
      var secId = String(kid.section_id);
      var ov = sectionOverrides[secId] || {};
      var winStart = ov.startTime ? timeToMin(ov.startTime) : defaultStart;
      var winEnd = ov.endTime ? timeToMin(ov.endTime) : defaultEnd;
      if (winEnd <= winStart) { winStart = defaultStart; winEnd = defaultEnd; }

      var par = childToParent[String(kid.id)] || (kid.parent_id ? parentMap[String(kid.parent_id)] : null);
      var rawPhone = (par && (par.phone || par.whatsapp_phone)) || kid.parent_phone || kid.phone || '';
      var normPhone = normalizeDZPhone(rawPhone);
      var parentKey = (par && (par.user_id || par.id)) ? String(par.user_id || par.id) : (normPhone || ('child_' + kid.id));

      for (var dIdx = 0; dIdx < dates.length; dIdx++) {
        var dt = dates[dIdx];
        var bookings = dayBookings[dt] || [];
        if (bookings.length >= maxPerDay) continue;

        var pBusy = parentBusy[parentKey + '|' + dt] || [];
        var cursor = winStart;
        while (cursor + durationMin <= winEnd) {
          var slotStart = cursor;
          var slotEnd = cursor + durationMin;

          // Check room/center slot collision (including break buffer)
          var roomClash = false;
          for (var b = 0; b < bookings.length; b++) {
            if (intervalsOverlap(slotStart, slotEnd + breakMin, bookings[b].start, bookings[b].end + breakMin)) {
              roomClash = true;
              break;
            }
          }
          if (!roomClash) {
            // Check multi-child parent conflict (parent cannot be in two meetings overlapping or back-to-back without break)
            var parClash = false;
            for (var pb = 0; pb < pBusy.length; pb++) {
              if (intervalsOverlap(slotStart, slotEnd + breakMin, pBusy[pb].start, pBusy[pb].end + breakMin)) {
                parClash = true;
                break;
              }
            }
            if (!parClash) {
              bookings.push({ start: slotStart, end: slotEnd });
              dayBookings[dt] = bookings;
              pBusy.push({ start: slotStart, end: slotEnd });
              parentBusy[parentKey + '|' + dt] = pBusy;

              var secObj = eligibleSecMap[secId] || {};
              return {
                id: 'appt_' + programId + '_' + kid.id,
                program_id: programId,
                child_id: kid.id,
                child_name: kid.full_name || '—',
                section_id: kid.section_id,
                section_name: secObj.name || '—',
                parent_id: (par && (par.user_id || par.id)) || kid.parent_id || null,
                parent_name: (par && par.full_name) || kid.parent_name || 'ولي الأمر',
                parent_phone: normPhone,
                whatsapp_opt_in: par ? (par.whatsapp_opt_in !== false) : true,
                eval_type: evalType,
                eval_type_label: evalLabel,
                meeting_date: dt,
                start_time: minToTime(slotStart),
                end_time: minToTime(slotEnd),
                status: 'draft',
                whatsapp_status: 'not_sent',
                whatsapp_error: null,
                idempotency_key: buildIdempotencyKey(programId, kid.id, evalType),
                cancelled_at: null,
                cancelled_by: null,
                cancel_reason: null,
                needs_parent_cancel_notice: false
              };
            }
          }
          cursor += (durationMin + breakMin);
        }
      }
      return null;
    }

    targetKids.forEach(function (kid) {
      var slot = findSlotForChild(kid);
      if (slot) {
        scheduled.push(slot);
      } else {
        var secObj = eligibleSecMap[String(kid.section_id)] || {};
        unscheduled.push({
          child_id: kid.id,
          child_name: kid.full_name || '—',
          section_name: secObj.name || '—',
          reason: dates.length === 0
            ? 'لا توجد أيام استقبال صالحة ضمن نطاق التواريخ المحدد.'
            : 'عدم توفر فترات زمنية كافية ضمن الحد اليومي وساعات الاستقبال المحددة.'
        });
      }
    });

    return {
      programId: programId,
      scheduled: scheduled,
      unscheduled: unscheduled,
      summary: {
        totalTarget: targetKids.length,
        scheduledCount: scheduled.length,
        unscheduledCount: unscheduled.length,
        daysUsed: Object.keys(dayBookings).length
      }
    };
  }

  /**
   * Validates a manual date/time edit against active (non-cancelled) appointments
   * Prevents room/center overlap and multi-child parent conflicts.
   */
  function validateManualEdit(allAppts, apptId, newDate, newStartTime, durationMin, breakMin) {
    var target = null;
    for (var i = 0; i < allAppts.length; i++) {
      if (String(allAppts[i].id) === String(apptId)) { target = allAppts[i]; break; }
    }
    if (!target) return { ok: false, error: 'الموعد غير موجود.' };
    if (!newDate || !/^\d{4}-\d{2}-\d{2}$/.test(newDate)) return { ok: false, error: 'تاريخ الموعد غير صالح.' };
    var ns = timeToMin(newStartTime);
    var dur = Math.max(5, parseInt(durationMin, 10) || (timeToMin(target.end_time) - timeToMin(target.start_time)) || 20);
    var brk = Math.max(0, parseInt(breakMin, 10) || 0);
    var ne = ns + dur;

    for (var j = 0; j < allAppts.length; j++) {
      var other = allAppts[j];
      if (String(other.id) === String(apptId) || other.status === 'cancelled') continue;
      if (other.meeting_date !== newDate) continue;
      var os = timeToMin(other.start_time);
      var oe = timeToMin(other.end_time);
      if (intervalsOverlap(ns, ne + brk, os, oe + brk)) {
        var sameParent = (target.parent_id && other.parent_id && String(target.parent_id) === String(other.parent_id)) ||
                         (target.parent_phone && other.parent_phone && target.parent_phone === other.parent_phone);
        return {
          ok: false,
          error: sameParent
            ? ('تعارض موعد لنفس الولي مع الطفل: ' + other.child_name + ' (' + other.start_time + ')')
            : ('تعارض في التوقيت مع موعد الطفل: ' + other.child_name + ' (' + other.start_time + '–' + other.end_time + ')')
        };
      }
    }
    return { ok: true, start_time: minToTime(ns), end_time: minToTime(ne) };
  }

  /**
   * Soft-cancel an appointment (never hard-deletes).
   * Records reason, timestamp, actor, and flags warning if WhatsApp invite was already sent.
   */
  function cancelAppointment(appt, reason, actorName) {
    if (!appt) return null;
    var wasSent = ['sent', 'delivered', 'read'].indexOf(appt.whatsapp_status) >= 0;
    appt.prev_status = appt.status !== 'cancelled' ? appt.status : (appt.prev_status || 'draft');
    appt.status = 'cancelled';
    appt.cancel_reason = String(reason || 'إلغاء إداري').trim();
    appt.cancelled_at = new Date().toISOString();
    appt.cancelled_by = actorName || 'الإدارة';
    appt.needs_parent_cancel_notice = wasSent;
    return appt;
  }

  function restoreAppointment(appt) {
    if (!appt || appt.status !== 'cancelled') return appt;
    appt.status = appt.prev_status && appt.prev_status !== 'cancelled' ? appt.prev_status : 'draft';
    appt.needs_parent_cancel_notice = false;
    return appt;
  }

  function cancelAllUnapproved(appts, reason, actorName) {
    var count = 0;
    (appts || []).forEach(function (a) {
      if (a.status === 'draft') {
        cancelAppointment(a, reason || 'إلغاء جماعي للمواعيد غير المعتمدة', actorName);
        count++;
      }
    });
    return count;
  }

  function approveAppointments(appts, ids) {
    var idSet = {};
    (ids || []).forEach(function (id) { idSet[String(id)] = true; });
    var count = 0;
    (appts || []).forEach(function (a) {
      if (a.status === 'draft' && (!ids || idSet[String(a.id)])) {
        a.status = 'approved';
        count++;
      }
    });
    return count;
  }

  /**
   * Builds the official WhatsApp Cloud API payload for template "dah_evaluation_meeting"
   * Strict 4 parameters:
   *   {{1}} Child full name
   *   {{2}} Meeting date (DD/MM/YYYY)
   *   {{3}} Meeting time (HH:MM)
   *   {{4}} Evaluation type label
   */
  function buildTemplatePayload(appt) {
    if (!appt) throw new Error('بيانات الموعد غير متوفرة.');
    if (appt.status === 'cancelled') throw new Error('لا يمكن إرسال دعوة لموعد ملغى.');
    if (appt.status === 'draft') throw new Error('يجب اعتماد الموعد أولاً قبل إرسال دعوة WhatsApp.');
    if (!appt.parent_phone) throw new Error('رقم هاتف الولي غير متوفر أو غير صالح.');
    if (appt.whatsapp_opt_in === false) throw new Error('الولي غير موافق على استقبال رسائل WhatsApp.');

    return {
      to: appt.parent_phone,
      template_name: TEMPLATE_NAME,
      language: 'ar',
      idempotency_key: appt.idempotency_key || buildIdempotencyKey(appt.program_id, appt.child_id, appt.eval_type),
      parameters: [
        String(appt.child_name || ''),
        formatDateDMY(appt.meeting_date),
        String(appt.start_time || ''),
        String(appt.eval_type_label || getEvalTypeMeta(appt.eval_type).label)
      ]
    };
  }

  /**
   * Dispatches WhatsApp invites safely with duplicate prevention & retry on failed only.
   */
  async function dispatchInvites(appts, ids, sendFn) {
    var idSet = {};
    (ids || []).forEach(function (id) { idSet[String(id)] = true; });
    var results = { sent: 0, skipped: 0, failed: 0, errors: [] };

    for (var i = 0; i < (appts || []).length; i++) {
      var a = appts[i];
      if (ids && !idSet[String(a.id)]) continue;
      if (a.status !== 'approved' && !(a.status === 'sent' && a.whatsapp_status === 'failed')) {
        results.skipped++;
        continue;
      }
      // Prevent duplicate send if already sent/delivered/read
      if (['sent', 'delivered', 'read'].indexOf(a.whatsapp_status) >= 0) {
        results.skipped++;
        continue;
      }
      try {
        var payload = buildTemplatePayload(a);
        a.whatsapp_status = 'sending';
        a.whatsapp_error = null;
        var resp = await sendFn(payload, a);
        if (resp && resp.ok === false) {
          throw new Error(resp.error || 'فشل الإرسال عبر WhatsApp.');
        }
        a.whatsapp_status = 'sent';
        a.status = 'sent';
        a.sent_at = new Date().toISOString();
        results.sent++;
      } catch (err) {
        a.whatsapp_status = 'failed';
        a.whatsapp_error = (err && err.message) || 'خطأ في الإرسال';
        results.failed++;
        results.errors.push({ id: a.id, child_name: a.child_name, error: a.whatsapp_error });
      }
    }
    return results;
  }

  function applyWebhookStatus(appts, keyOrId, newWaStatus, parentConfirmed) {
    var updated = 0;
    (appts || []).forEach(function (a) {
      if (String(a.id) === String(keyOrId) || String(a.idempotency_key) === String(keyOrId)) {
        if (WA_STATUS_META[newWaStatus]) a.whatsapp_status = newWaStatus;
        if (parentConfirmed) a.status = 'confirmed';
        updated++;
      }
    });
    return updated;
  }

  function computeDashboardStats(appts) {
    var list = appts || [];
    var s = {
      total: list.length,
      approved: 0,
      notSent: 0,
      sent: 0,
      delivered: 0,
      confirmed: 0,
      cancelled: 0,
      needsAttention: 0
    };
    list.forEach(function (a) {
      if (a.status === 'cancelled') {
        s.cancelled++;
        if (a.needs_parent_cancel_notice) s.needsAttention++;
        return;
      }
      if (a.status === 'approved' || a.status === 'sent' || a.status === 'confirmed') s.approved++;
      if (a.whatsapp_status === 'not_sent') s.notSent++;
      if (['sent', 'delivered', 'read'].indexOf(a.whatsapp_status) >= 0) s.sent++;
      if (['delivered', 'read'].indexOf(a.whatsapp_status) >= 0) s.delivered++;
      if (a.status === 'confirmed') s.confirmed++;
      if (a.whatsapp_status === 'failed' || !a.parent_phone || a.whatsapp_opt_in === false) s.needsAttention++;
    });
    return s;
  }

  function filterAppointments(appts, filters) {
    var f = filters || {};
    var q = String(f.query || '').trim().toLowerCase();
    return (appts || []).filter(function (a) {
      if (f.sectionId && String(a.section_id) !== String(f.sectionId)) return false;
      if (f.date && String(a.meeting_date) !== String(f.date)) return false;
      if (f.evalType && String(a.eval_type) !== String(f.evalType)) return false;
      if (f.status && String(a.status) !== String(f.status)) return false;
      if (q) {
        var hay = (String(a.child_name || '') + ' ' + String(a.parent_name || '') + ' ' + String(a.parent_phone || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  /**
   * Mounts the redesigned Premium Glassmorphism Evaluation Appointments Scheduler UI inside `secAppts`.
   */
  function mountSchedulerUI(container, ctx) {
    if (!container || !ctx || typeof ctx.h !== 'function') return;
    var h = ctx.h;
    var toast = ctx.toast || function () {};
    var ask = ctx.ask || function () { return Promise.resolve(true); };
    var eligibleSections = filterEligibleSections(ctx.sections || []);

    var state = {
      activeTab: 'setup', // 'setup' | 'review' | 'dashboard'
      evalType: 't1',
      selectedSecIds: eligibleSections.map(function (s) { return String(s.id); }),
      startDate: new Date().toISOString().slice(0, 10),
      endDate: new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10),
      daysOfWeek: [0, 1, 2, 3, 4],
      startTime: '08:30',
      endTime: '13:30',
      durationMin: 20,
      breakMin: 5,
      maxPerDay: 12,
      sectionOverrides: {},
      showOverrides: false,
      appointments: [],
      unscheduled: [],
      selectedIds: {},
      filters: { query: '', sectionId: '', date: '', evalType: '', status: '' }
    };

    var wrapper = h('section', {
      class: 'dah-eval-sched-root dah-glass-panel',
      style: 'margin-top:22px; padding:20px; border-radius:20px; background:rgba(255,255,255,0.78); backdrop-filter:blur(18px); -webkit-backdrop-filter:blur(18px); border:1px solid rgba(147,197,253,0.55); box-shadow:0 14px 40px rgba(22,59,101,0.09); direction:rtl;'
    });
    container.appendChild(wrapper);

    function renderAll() {
      wrapper.innerHTML = '';

      // Top Header + 3 Clean Step Tabs
      var header = h('div', { style: 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:18px; padding-bottom:14px; border-bottom:1px solid rgba(203,213,225,0.65);' },
        h('div', null,
          h('h2', { style: 'margin:0; font-size:18px; font-weight:900; color:#163B65;', text: 'نظام برمجة مواعيد التقييم ودعوات WhatsApp' }),
          h('p', { style: 'margin:4px 0 0; font-size:12.5px; color:#475569;', text: 'إنشاء وتوزيع ذكي للمواعيد الفردية مع استبعاد البستنة والتمهين تلقائيًا، ومراجعة كاملة قبل الاعتماد والإرسال.' })
        ),
        h('div', { style: 'display:flex; gap:6px; flex-wrap:wrap; background:rgba(226,232,240,0.55); padding:4px; border-radius:13px;' },
          [
            { id: 'setup', label: '1. إعداد البرنامج' },
            { id: 'review', label: '2. المراجعة والاعتماد (' + state.appointments.length + ')' },
            { id: 'dashboard', label: '3. لوحة المتابعة' }
          ].map(function (tb) {
            var active = state.activeTab === tb.id;
            return h('button', {
              type: 'button',
              style: 'padding:8px 14px; border-radius:10px; border:none; font-size:12.5px; font-weight:800; cursor:pointer; transition:all .2s ease; ' +
                     (active ? 'background:linear-gradient(135deg,#163B65,#2563EB); color:#FFFFFF; box-shadow:0 4px 12px rgba(37,99,235,0.22);' : 'background:transparent; color:#334155;'),
              text: tb.label,
              onclick: function () { state.activeTab = tb.id; renderAll(); }
            });
          })
        )
      );
      wrapper.appendChild(header);

      if (state.activeTab === 'setup') renderSetupTab();
      else if (state.activeTab === 'review') renderReviewTab();
      else renderDashboardTab();
    }

    function renderSetupTab() {
      var grid = h('div', { style: 'display:grid; grid-template-columns:repeat(auto-fit, minmax(230px, 1fr)); gap:14px;' });

      // Evaluation Type
      var evSel = h('select', { style: 'width:100%; padding:10px 12px; border-radius:11px; border:1.5px solid #CBD5E1; background:#FFF; font-family:inherit; font-size:13px;' });
      EVAL_TYPES.forEach(function (et) {
        var o = h('option', { value: et.key, text: et.label });
        if (et.key === state.evalType) o.selected = true;
        evSel.appendChild(o);
      });
      evSel.onchange = function () { state.evalType = evSel.value; };
      grid.appendChild(h('div', null,
        h('label', { style: 'display:block; font-size:12.5px; font-weight:800; color:#163B65; margin-bottom:5px;', text: '1. نوع التقييم *' }),
        evSel
      ));

      // Dates
      var sdIn = h('input', { type: 'date', value: state.startDate, style: 'width:100%; box-sizing:border-box; padding:9px 11px; border-radius:11px; border:1.5px solid #CBD5E1; background:#FFF;' });
      sdIn.onchange = function () { state.startDate = sdIn.value; };
      grid.appendChild(h('div', null,
        h('label', { style: 'display:block; font-size:12.5px; font-weight:800; color:#163B65; margin-bottom:5px;', text: '3. تاريخ بداية البرنامج *' }),
        sdIn
      ));

      var edIn = h('input', { type: 'date', value: state.endDate, style: 'width:100%; box-sizing:border-box; padding:9px 11px; border-radius:11px; border:1.5px solid #CBD5E1; background:#FFF;' });
      edIn.onchange = function () { state.endDate = edIn.value; };
      grid.appendChild(h('div', null,
        h('label', { style: 'display:block; font-size:12.5px; font-weight:800; color:#163B65; margin-bottom:5px;', text: 'تاريخ نهاية البرنامج *' }),
        edIn
      ));

      // Times & Durations
      var stIn = h('input', { type: 'time', value: state.startTime, style: 'width:100%; box-sizing:border-box; padding:9px 11px; border-radius:11px; border:1.5px solid #CBD5E1; background:#FFF;' });
      stIn.onchange = function () { state.startTime = stIn.value; };
      grid.appendChild(h('div', null,
        h('label', { style: 'display:block; font-size:12.5px; font-weight:800; color:#163B65; margin-bottom:5px;', text: '5. بداية الاستقبال اليومي' }),
        stIn
      ));

      var etIn = h('input', { type: 'time', value: state.endTime, style: 'width:100%; box-sizing:border-box; padding:9px 11px; border-radius:11px; border:1.5px solid #CBD5E1; background:#FFF;' });
      etIn.onchange = function () { state.endTime = etIn.value; };
      grid.appendChild(h('div', null,
        h('label', { style: 'display:block; font-size:12.5px; font-weight:800; color:#163B65; margin-bottom:5px;', text: 'نهاية الاستقبال اليومي' }),
        etIn
      ));

      var durIn = h('input', { type: 'number', min: '5', max: '120', value: String(state.durationMin), style: 'width:100%; box-sizing:border-box; padding:9px 11px; border-radius:11px; border:1.5px solid #CBD5E1; background:#FFF;' });
      durIn.onchange = function () { state.durationMin = parseInt(durIn.value, 10) || 20; };
      grid.appendChild(h('div', null,
        h('label', { style: 'display:block; font-size:12.5px; font-weight:800; color:#163B65; margin-bottom:5px;', text: '6. مدة اللقاء (بالدقائق)' }),
        durIn
      ));

      var brkIn = h('input', { type: 'number', min: '0', max: '60', value: String(state.breakMin), style: 'width:100%; box-sizing:border-box; padding:9px 11px; border-radius:11px; border:1.5px solid #CBD5E1; background:#FFF;' });
      brkIn.onchange = function () { state.breakMin = parseInt(brkIn.value, 10) || 0; };
      grid.appendChild(h('div', null,
        h('label', { style: 'display:block; font-size:12.5px; font-weight:800; color:#163B65; margin-bottom:5px;', text: '7. مدة الاستراحة بين اللقاءات (دقيقة)' }),
        brkIn
      ));

      var maxIn = h('input', { type: 'number', min: '1', max: '60', value: String(state.maxPerDay), style: 'width:100%; box-sizing:border-box; padding:9px 11px; border-radius:11px; border:1.5px solid #CBD5E1; background:#FFF;' });
      maxIn.onchange = function () { state.maxPerDay = parseInt(maxIn.value, 10) || 12; };
      grid.appendChild(h('div', null,
        h('label', { style: 'display:block; font-size:12.5px; font-weight:800; color:#163B65; margin-bottom:5px;', text: '8. العدد الأقصى للأولياء يوميًا' }),
        maxIn
      ));

      wrapper.appendChild(grid);

      // Days of Week
      var daysBox = h('div', { style: 'margin-top:14px; padding:12px; border-radius:13px; background:rgba(248,250,252,0.85); border:1px solid #CBD5E1;' },
        h('div', { style: 'font-size:12.5px; font-weight:800; color:#163B65; margin-bottom:8px;', text: '4. أيام الاستقبال *' })
      );
      var daysRow = h('div', { style: 'display:flex; flex-wrap:wrap; gap:8px;' });
      DAYS_AR.forEach(function (d) {
        var on = state.daysOfWeek.indexOf(d.dow) >= 0;
        var chip = h('label', {
          style: 'display:inline-flex; align-items:center; gap:6px; padding:6px 12px; border-radius:10px; cursor:pointer; font-size:12.5px; font-weight:700; border:1.5px solid ' + (on ? '#2563EB' : '#CBD5E1') + '; background:' + (on ? '#DBEAFE' : '#FFF') + '; color:' + (on ? '#1E3A8A' : '#334155') + ';'
        });
        var cb = h('input', { type: 'checkbox' });
        cb.checked = on;
        cb.onchange = function () {
          if (cb.checked) { if (state.daysOfWeek.indexOf(d.dow) < 0) state.daysOfWeek.push(d.dow); }
          else { state.daysOfWeek = state.daysOfWeek.filter(function (x) { return x !== d.dow; }); }
          renderAll();
        };
        chip.appendChild(cb);
        chip.appendChild(h('span', { text: d.label }));
        daysRow.appendChild(chip);
      });
      daysBox.appendChild(daysRow);
      wrapper.appendChild(daysBox);

      // Target Sections (excluding البستنة & التمهين)
      var secBox = h('div', { style: 'margin-top:14px; padding:12px; border-radius:13px; background:rgba(248,250,252,0.85); border:1px solid #CBD5E1;' });
      secBox.appendChild(h('div', { style: 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;' },
        h('span', { style: 'font-size:12.5px; font-weight:800; color:#163B65;', text: '2. الأقسام المستهدفة (مع استبعاد البستنة والتمهين تلقائيًا) *' }),
        h('div', { style: 'display:flex; gap:6px;' },
          h('button', { type: 'button', style: 'padding:4px 10px; border-radius:8px; border:1px solid #93C5FD; background:#EFF6FF; color:#1E40AF; font-size:11.5px; font-weight:700; cursor:pointer;', text: 'تحديد الكل', onclick: function () { state.selectedSecIds = eligibleSections.map(function (s) { return String(s.id); }); renderAll(); } }),
          h('button', { type: 'button', style: 'padding:4px 10px; border-radius:8px; border:1px solid #CBD5E1; background:#FFF; color:#475569; font-size:11.5px; font-weight:700; cursor:pointer;', text: 'إلغاء الكل', onclick: function () { state.selectedSecIds = []; renderAll(); } })
        )
      ));
      var secChips = h('div', { style: 'display:flex; flex-wrap:wrap; gap:8px;' });
      eligibleSections.forEach(function (sec) {
        var sid = String(sec.id);
        var on = state.selectedSecIds.indexOf(sid) >= 0;
        var chip = h('label', {
          style: 'display:inline-flex; align-items:center; gap:6px; padding:6px 12px; border-radius:10px; cursor:pointer; font-size:12.5px; font-weight:700; border:1.5px solid ' + (on ? '#2563EB' : '#CBD5E1') + '; background:' + (on ? '#DBEAFE' : '#FFF') + '; color:' + (on ? '#1E3A8A' : '#334155') + ';'
        });
        var cb = h('input', { type: 'checkbox' });
        cb.checked = on;
        cb.onchange = function () {
          if (cb.checked) { if (state.selectedSecIds.indexOf(sid) < 0) state.selectedSecIds.push(sid); }
          else { state.selectedSecIds = state.selectedSecIds.filter(function (x) { return x !== sid; }); }
          renderAll();
        };
        chip.appendChild(cb);
        chip.appendChild(h('span', { text: sec.name }));
        secChips.appendChild(chip);
      });
      secBox.appendChild(secChips);

      // Optional Per-Section Custom Times
      var ovToggle = h('button', {
        type: 'button',
        style: 'margin-top:10px; background:transparent; border:none; color:#2563EB; font-size:12px; font-weight:800; cursor:pointer; padding:0;',
        text: state.showOverrides ? '▾ إخفاء تخصيص أوقات الأقسام' : '▸ 9. تخصيص أوقات مختلفة لكل قسم (اختياري)',
        onclick: function () { state.showOverrides = !state.showOverrides; renderAll(); }
      });
      secBox.appendChild(ovToggle);
      if (state.showOverrides) {
        var ovList = h('div', { style: 'margin-top:10px; display:grid; gap:8px;' });
        eligibleSections.filter(function (s) { return state.selectedSecIds.indexOf(String(s.id)) >= 0; }).forEach(function (sec) {
          var sid = String(sec.id);
          var curOv = state.sectionOverrides[sid] || { startTime: '', endTime: '' };
          var s1 = h('input', { type: 'time', value: curOv.startTime || '', style: 'padding:6px 8px; border-radius:8px; border:1px solid #CBD5E1;' });
          var s2 = h('input', { type: 'time', value: curOv.endTime || '', style: 'padding:6px 8px; border-radius:8px; border:1px solid #CBD5E1;' });
          s1.onchange = function () { state.sectionOverrides[sid] = { startTime: s1.value, endTime: s2.value }; };
          s2.onchange = function () { state.sectionOverrides[sid] = { startTime: s1.value, endTime: s2.value }; };
          ovList.appendChild(h('div', { style: 'display:flex; align-items:center; gap:8px; flex-wrap:wrap; background:#FFF; padding:8px 10px; border-radius:10px; border:1px solid #E2E8F0;' },
            h('strong', { style: 'min-width:140px; font-size:12.5px; color:#163B65;', text: sec.name }),
            h('span', { style: 'font-size:12px; color:#64748B;', text: 'من:' }), s1,
            h('span', { style: 'font-size:12px; color:#64748B;', text: 'إلى:' }), s2
          ));
        });
        secBox.appendChild(ovList);
      }
      wrapper.appendChild(secBox);

      // Action Button: Auto-Distribute
      wrapper.appendChild(h('div', { style: 'margin-top:16px; display:flex; gap:10px; flex-wrap:wrap; align-items:center;' },
        h('button', {
          type: 'button',
          style: 'background:linear-gradient(135deg,#163B65,#2563EB); color:#FFF; border:none; padding:12px 22px; border-radius:12px; font-size:14px; font-weight:900; cursor:pointer; box-shadow:0 8px 20px rgba(37,99,235,0.24);',
          text: 'إنشاء المواعيد تلقائيًا (معاينة قبل الاعتماد)',
          onclick: function () {
            if (!state.selectedSecIds.length) { toast('يرجى اختيار قسم واحد على الأقل.', 'err'); return; }
            var out = distributeMeetings({
              evalType: state.evalType,
              sectionIds: state.selectedSecIds,
              startDate: state.startDate,
              endDate: state.endDate,
              daysOfWeek: state.daysOfWeek,
              startTime: state.startTime,
              endTime: state.endTime,
              durationMin: state.durationMin,
              breakMin: state.breakMin,
              maxPerDay: state.maxPerDay,
              sectionOverrides: state.sectionOverrides
            }, ctx.kids || [], ctx.sections || [], ctx.parents || [], ctx.parentChildren || []);
            state.appointments = out.scheduled;
            state.unscheduled = out.unscheduled;
            state.selectedIds = {};
            state.activeTab = 'review';
            toast('تم توزيع ' + out.scheduled.length + ' موعد للمراجعة (لم يُرسل أي إشعار بعد).', 'ok');
            renderAll();
          }
        }),
        h('span', { style: 'font-size:12px; color:#64748B;', text: 'لن يتم إرسال أي رسائل WhatsApp تلقائيًا قبل المراجعة والاعتماد اليدوي.' })
      ));
    }

    function renderReviewTab() {
      // Unscheduled overflow alert
      if (state.unscheduled.length) {
        var uBox = h('div', { style: 'margin-bottom:14px; padding:12px 14px; border-radius:13px; background:#EFF6FF; border:1.5px solid #93C5FD; color:#1E3A8A;' },
          h('div', { style: 'font-weight:900; font-size:13.5px; margin-bottom:6px;', text: 'أطفال لم يحصلوا على موعد لعدم كفاية الفترات (' + state.unscheduled.length + '):' })
        );
        state.unscheduled.forEach(function (u) {
          uBox.appendChild(h('div', { style: 'font-size:12.5px; margin-top:3px;', text: '• ' + u.child_name + ' (' + u.section_name + ') — ' + u.reason }));
        });
        wrapper.appendChild(uBox);
      }

      // Warning banner if any cancelled appointment already had WhatsApp sent
      var sentCancelled = state.appointments.filter(function (a) { return a.status === 'cancelled' && a.needs_parent_cancel_notice; });
      if (sentCancelled.length) {
        wrapper.appendChild(h('div', { style: 'margin-bottom:14px; padding:12px 14px; border-radius:13px; background:#FEF2F2; border:1.5px solid #FCA5A5; color:#991B1B; font-size:12.5px; font-weight:700;' },
          h('div', { text: 'تنبيه هام: يوجد ' + sentCancelled.length + ' موعد ملغى سبق إرسال دعوة WhatsApp بشأنه — يرجى إبلاغ الأولياء المعنيين بالإلغاء عبر إشعار منفصل.' })
        ));
      }

      // Bulk Action Toolbar
      var selKeys = Object.keys(state.selectedIds).filter(function (id) { return state.selectedIds[id]; });
      var toolbar = h('div', { style: 'display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px; padding:10px 12px; border-radius:13px; background:rgba(241,245,249,0.85); border:1px solid #CBD5E1; align-items:center;' },
        h('button', {
          type: 'button',
          style: 'padding:8px 14px; border-radius:10px; border:none; background:#163B65; color:#FFF; font-size:12.5px; font-weight:800; cursor:pointer;',
          text: selKeys.length ? ('اعتماد المحدد (' + selKeys.length + ')') : 'اعتماد جميع المواعيد غير المعتمدة',
          onclick: function () {
            var n = approveAppointments(state.appointments, selKeys.length ? selKeys : null);
            if (ctx.C && typeof ctx.C.rest === 'function' && n > 0) {
              var toSave = state.appointments.filter(function (a) { return a.status === 'approved' && !a.db_id; }).map(function (a) {
                return {
                  child_id: a.child_id, section_id: a.section_id || null, parent_id: a.parent_id || null,
                  parent_phone: a.parent_phone || null, eval_type: a.eval_type || 't1',
                  meeting_date: a.meeting_date, start_time: a.start_time, end_time: a.end_time,
                  status: 'approved', whatsapp_status: a.whatsapp_status || 'not_sent', idempotency_key: a.idempotency_key
                };
              });
              if (toSave.length) {
                ctx.C.rest('POST', '/evaluation_appointments', toSave).then(function (saved) {
                  if (Array.isArray(saved)) {
                    var byKey = {};
                    saved.forEach(function (r) { byKey[r.idempotency_key] = r.id; });
                    state.appointments.forEach(function (a) { if (byKey[a.idempotency_key]) a.db_id = byKey[a.idempotency_key]; });
                  }
                }).catch(function () {});
              }
            }
            toast('تم اعتماد وحفظ ' + n + ' موعد.', 'ok');
            renderAll();
          }
        }),
        h('button', {
          type: 'button',
          style: 'padding:8px 14px; border-radius:10px; border:none; background:#2563EB; color:#FFF; font-size:12.5px; font-weight:800; cursor:pointer;',
          text: 'إرسال عبر WhatsApp للمعتمدة' + (selKeys.length ? (' (' + selKeys.length + ')') : ''),
          onclick: async function () {
            var targetList = selKeys.length
              ? state.appointments.filter(function (x) { return !!state.selectedIds[x.id]; })
              : state.appointments;
            var sendable = targetList.filter(function (x) {
              return x.status !== 'cancelled' && ['sent', 'delivered', 'read'].indexOf(x.whatsapp_status) < 0;
            });
            if (!sendable.length) {
              toast('جميع المواعيد المحددة تم إرسال دعواتها مسبقًا.', 'ok');
              return;
            }
            var hasDrafts = sendable.some(function (x) { return x.status === 'draft'; });
            var ok = await ask({
              title: hasDrafts ? 'اعتماد وإرسال دعوات WhatsApp' : 'تأكيد إرسال دعوات WhatsApp',
              msg: (hasDrafts ? 'سيتم اعتماد ' : 'سيتم إرسال ') + sendable.length + ' موعد وإرسال قالب dah_evaluation_meeting عبر WhatsApp الآن. هل تتابع؟',
              ok: hasDrafts ? 'اعتماد وإرسال الآن' : 'إرسال الآن'
            });
            if (!ok) return;
            // Auto-approve any drafts that the admin just explicitly confirmed
            approveAppointments(state.appointments, sendable.map(function (x) { return x.id; }));
            if (ctx.C && typeof ctx.C.rest === 'function') {
              var toSave = sendable.filter(function (a) { return !a.db_id; }).map(function (a) {
                return {
                  child_id: a.child_id, section_id: a.section_id || null, parent_id: a.parent_id || null,
                  parent_phone: a.parent_phone || null, eval_type: a.eval_type || 't1',
                  meeting_date: a.meeting_date, start_time: a.start_time, end_time: a.end_time,
                  status: 'approved', whatsapp_status: 'not_sent', idempotency_key: a.idempotency_key
                };
              });
              if (toSave.length) {
                try {
                  var saved = await ctx.C.rest('POST', '/evaluation_appointments', toSave);
                  if (Array.isArray(saved)) {
                    var byKey = {};
                    saved.forEach(function (r) { byKey[r.idempotency_key] = r.id; });
                    state.appointments.forEach(function (a) { if (byKey[a.idempotency_key]) a.db_id = byKey[a.idempotency_key]; });
                  }
                } catch (_eSave) {}
              }
            }
            var res = await dispatchInvites(state.appointments, sendable.map(function (x) { return x.id; }), async function (payload, a) {
              if (ctx.C && typeof ctx.C.fn === 'function') {
                return await ctx.C.fn('send-whatsapp', Object.assign({ action: 'evaluation_meeting', child_id: a.child_id, parent_name: a.parent_name, appointment_id: a.db_id || null }, payload));
              }
              return { ok: false, error: 'دالة send-whatsapp غير متاحة في هذه الجلسة.' };
            });
            var errDetail = (res.errors && res.errors.length) ? (' — السبب: ' + res.errors[0].error) : '';
            toast('تم الإرسال: ' + res.sent + ' | فشل: ' + res.failed + ' | تم التخطي: ' + res.skipped + errDetail, res.failed ? 'err' : 'ok');
            renderAll();
          }
        }),
        selKeys.length ? h('button', {
          type: 'button',
          style: 'padding:8px 12px; border-radius:10px; border:1px solid #FCA5A5; background:#FEF2F2; color:#991B1B; font-size:12px; font-weight:800; cursor:pointer;',
          text: 'حذف المحدد (' + selKeys.length + ')',
          onclick: async function () {
            var ok = await ask({ title: 'حذف المواعيد المحددة؟', msg: 'سيتم حذف المواعيد المحددة نهائيًا من الجدول.', ok: 'تأكيد الحذف', danger: true });
            if (!ok) return;
            state.appointments = state.appointments.filter(function (a) { return !state.selectedIds[a.id]; });
            state.selectedIds = {};
            toast('تم حذف المواعيد المحددة.', 'ok');
            renderAll();
          }
        }) : null,
        h('button', {
          type: 'button',
          style: 'padding:8px 12px; border-radius:10px; border:1px solid #FCA5A5; background:#FFF; color:#991B1B; font-size:12px; font-weight:800; cursor:pointer;',
          text: 'حذف جميع غير المعتمدة',
          onclick: async function () {
            var ok = await ask({ title: 'حذف جميع المواعيد غير المعتمدة؟', msg: 'سيتم حذف جميع المواعيد غير المعتمدة من الجدول نهائيًا.', ok: 'تأكيد الحذف', danger: true });
            if (!ok) return;
            var before = state.appointments.length;
            state.appointments = state.appointments.filter(function (a) { return a.status !== 'draft'; });
            toast('تم حذف ' + (before - state.appointments.length) + ' موعد غير معتمد.', 'ok');
            renderAll();
          }
        }),
        h('button', {
          type: 'button',
          style: 'padding:8px 12px; border-radius:10px; border:1px solid #CBD5E1; background:#FFF; color:#334155; font-size:12px; font-weight:700; cursor:pointer;',
          text: 'تعديل الإعدادات وإعادة التوزيع',
          onclick: function () { state.activeTab = 'setup'; renderAll(); }
        })
      );
      wrapper.appendChild(toolbar);

      if (!state.appointments.length) {
        wrapper.appendChild(h('p', { style: 'text-align:center; color:#64748B; padding:24px;', text: 'لم يتم إنشاء مواعيد بعد. انتقل إلى «إعداد البرنامج» واضغط على «إنشاء المواعيد تلقائيًا».' }));
        return;
      }

      // Responsive Glass Cards List (mobile-friendly & uncluttered)
      var listWrap = h('div', { style: 'display:grid; gap:10px;' });
      state.appointments.forEach(function (a) {
        var stM = getStatusMeta(a.status);
        var waM = getWaStatusMeta(a.whatsapp_status);
        var cb = h('input', { type: 'checkbox' });
        cb.checked = !!state.selectedIds[a.id];
        cb.onchange = function () { state.selectedIds[a.id] = cb.checked; renderAll(); };

        var card = h('div', {
          style: 'padding:13px 15px; border-radius:14px; background:' + (a.status === 'cancelled' ? 'rgba(254,242,242,0.75)' : 'rgba(255,255,255,0.92)') + '; border:1px solid ' + stM.border + '; box-shadow:0 4px 14px rgba(15,35,66,0.05); display:flex; flex-direction:column; gap:8px;'
        },
          h('div', { style: 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;' },
            h('div', { style: 'display:flex; align-items:center; gap:9px;' },
              cb,
              h('div', null,
                h('strong', { style: 'font-size:14px; color:#163B65;', text: a.child_name }),
                h('div', { style: 'font-size:12px; color:#475569;', text: 'الولي: ' + a.parent_name + ' • القسم: ' + a.section_name + ' • الهاتف: ' + (a.parent_phone || 'غير مسجل') })
              )
            ),
            h('div', { style: 'display:flex; gap:6px; flex-wrap:wrap; align-items:center;' },
              h('span', { style: 'padding:4px 10px; border-radius:999px; font-size:11.5px; font-weight:800; background:' + stM.bg + '; color:' + stM.color + ';', text: stM.label }),
              h('span', { style: 'padding:4px 10px; border-radius:999px; font-size:11.5px; font-weight:700; background:' + waM.bg + '; color:' + waM.color + ';', text: 'WhatsApp: ' + waM.label })
            )
          ),
          h('div', { style: 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding-top:6px; border-top:1px dashed #E2E8F0; font-size:12.5px;' },
            h('div', { style: 'color:#1E293B; font-weight:700;', text: a.eval_type_label + ' — ' + formatDateDMY(a.meeting_date) + ' | ' + a.start_time + ' – ' + a.end_time }),
            h('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' },
              a.status !== 'cancelled' ? h('button', {
                type: 'button',
                style: 'padding:5px 10px; border-radius:8px; border:1px solid #93C5FD; background:#EFF6FF; color:#1E40AF; font-size:11.5px; font-weight:800; cursor:pointer;',
                text: 'تعديل التاريخ/الوقت',
                onclick: function () {
                  var nd = prompt('أدخل التاريخ الجديد (YYYY-MM-DD):', a.meeting_date);
                  if (!nd) return;
                  var nt = prompt('أدخل وقت البداية الجديد (HH:MM):', a.start_time);
                  if (!nt) return;
                  var chk = validateManualEdit(state.appointments, a.id, nd.trim(), nt.trim(), state.durationMin, state.breakMin);
                  if (!chk.ok) { toast(chk.error, 'err'); return; }
                  a.meeting_date = nd.trim();
                  a.start_time = chk.start_time;
                  a.end_time = chk.end_time;
                  toast('تم تحديث الموعد دون تعارض.', 'ok');
                  renderAll();
                }
              }) : null,
              (a.status !== 'cancelled' && ['sent', 'delivered', 'read'].indexOf(a.whatsapp_status) < 0) ? h('button', {
                type: 'button',
                style: 'padding:5px 10px; border-radius:8px; border:none; background:#2563EB; color:#FFF; font-size:11.5px; font-weight:800; cursor:pointer;',
                text: a.whatsapp_status === 'failed' ? 'إعادة إرسال WhatsApp' : 'إرسال عبر WhatsApp',
                onclick: async function () {
                  if (a.status === 'draft') {
                    var ok1 = await ask({ title: 'اعتماد وإرسال الدعوة', msg: 'سيتم اعتماد موعد ' + a.child_name + ' وإرسال دعوة WhatsApp فورًا. هل تتابع؟', ok: 'اعتماد وإرسال' });
                    if (!ok1) return;
                    a.status = 'approved';
                  }
                  var res = await dispatchInvites(state.appointments, [a.id], async function (payload) {
                    if (ctx.C && typeof ctx.C.fn === 'function') {
                      return await ctx.C.fn('send-whatsapp', Object.assign({ action: 'evaluation_meeting', child_id: a.child_id, parent_name: a.parent_name, appointment_id: a.db_id || null }, payload));
                    }
                    return { ok: false, error: 'دالة send-whatsapp غير متاحة في هذه الجلسة.' };
                  });
                  toast(res.sent ? 'تم إرسال الدعوة بنجاح عبر WhatsApp.' : (res.errors[0] ? res.errors[0].error : 'تعذر الإرسال.'), res.sent ? 'ok' : 'err');
                  renderAll();
                }
              }) : null,
              h('button', {
                type: 'button',
                style: 'padding:5px 10px; border-radius:8px; border:none; background:#DC2626; color:#FFFFFF; font-size:11.5px; font-weight:800; cursor:pointer;',
                text: 'حذف الموعد',
                onclick: async function () {
                  var ok = await ask({ title: 'حذف الموعد؟', msg: 'سيتم حذف موعد ' + a.child_name + ' نهائيًا من الجدول.', ok: 'حذف', danger: true });
                  if (!ok) return;
                  if (a.db_id && ctx.C && typeof ctx.C.rest === 'function') {
                    await ctx.C.rest('DELETE', '/evaluation_appointments?id=eq.' + encodeURIComponent(a.db_id)).catch(function () {});
                  }
                  state.appointments = state.appointments.filter(function (x) { return x.id !== a.id; });
                  delete state.selectedIds[a.id];
                  toast('تم حذف الموعد.', 'ok');
                  renderAll();
                }
              })
            )
          )
        );
        if (a.whatsapp_status === 'failed' && a.whatsapp_error) {
          card.appendChild(h('div', { style: 'font-size:12px; color:#991B1B; background:#FEF2F2; border:1px solid #FCA5A5; padding:6px 10px; border-radius:8px; font-weight:700;', text: 'سبب فشل الإرسال: ' + a.whatsapp_error }));
        }
        if (a.status === 'cancelled' && a.needs_parent_cancel_notice) {
          card.appendChild(h('div', { style: 'font-size:11.5px; color:#991B1B; font-weight:700;', text: '⚠ تم إرسال دعوة WhatsApp مسبقًا — يحتاج الولي إلى إشعار منفصل بالإلغاء.' }));
        }
        listWrap.appendChild(card);
      });
      wrapper.appendChild(listWrap);
    }

    function renderDashboardTab() {
      var stats = computeDashboardStats(state.appointments);
      var kpis = [
        { label: 'إجمالي المواعيد', val: stats.total, color: '#163B65' },
        { label: 'المواعيد المعتمدة', val: stats.approved, color: '#1E40AF' },
        { label: 'لم تُرسل دعواتها', val: stats.notSent, color: '#475569' },
        { label: 'الدعوات المرسلة', val: stats.sent, color: '#0369A1' },
        { label: 'تم تسليمها', val: stats.delivered, color: '#0284C7' },
        { label: 'مؤكدة من الأولياء', val: stats.confirmed, color: '#166534' },
        { label: 'المواعيد الملغاة', val: stats.cancelled, color: '#991B1B' },
        { label: 'تحتاج إلى معالجة', val: stats.needsAttention, color: '#B45309' }
      ];
      var kpiGrid = h('div', { style: 'display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:10px; margin-bottom:16px;' });
      kpis.forEach(function (k) {
        kpiGrid.appendChild(h('div', {
          style: 'padding:12px; border-radius:14px; background:rgba(255,255,255,0.9); border:1px solid rgba(147,197,253,0.45); box-shadow:0 4px 12px rgba(15,35,66,0.05); text-align:center;'
        },
          h('div', { style: 'font-size:22px; font-weight:900; color:' + k.color + ';', text: String(k.val) }),
          h('div', { style: 'font-size:11.5px; font-weight:700; color:#475569; margin-top:3px;', text: k.label })
        ));
      });
      wrapper.appendChild(kpiGrid);

      // Search & Filters
      var qIn = h('input', { type: 'search', placeholder: 'بحث باسم الطفل أو الولي...', value: state.filters.query, style: 'flex:1; min-width:180px; padding:8px 12px; border-radius:10px; border:1.5px solid #CBD5E1; background:#FFF;' });
      qIn.oninput = function () { state.filters.query = qIn.value; renderAll(); };

      var secF = h('select', { style: 'padding:8px 10px; border-radius:10px; border:1.5px solid #CBD5E1; background:#FFF;' },
        h('option', { value: '', text: 'كل الأقسام' })
      );
      eligibleSections.forEach(function (s) {
        var o = h('option', { value: String(s.id), text: s.name });
        if (String(s.id) === String(state.filters.sectionId)) o.selected = true;
        secF.appendChild(o);
      });
      secF.onchange = function () { state.filters.sectionId = secF.value; renderAll(); };

      var stF = h('select', { style: 'padding:8px 10px; border-radius:10px; border:1.5px solid #CBD5E1; background:#FFF;' },
        h('option', { value: '', text: 'كل الحالات' }),
        h('option', { value: 'draft', text: 'غير معتمد (مسودة)' }),
        h('option', { value: 'approved', text: 'معتمد' }),
        h('option', { value: 'sent', text: 'تم إرسال الدعوة' }),
        h('option', { value: 'confirmed', text: 'مؤكد من الولي' }),
        h('option', { value: 'cancelled', text: 'ملغى' })
      );
      stF.value = state.filters.status;
      stF.onchange = function () { state.filters.status = stF.value; renderAll(); };

      wrapper.appendChild(h('div', { style: 'display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px;' }, qIn, secF, stF));

      var filtered = filterAppointments(state.appointments, state.filters);
      var rowsBox = h('div', { style: 'display:grid; gap:8px;' });
      if (!filtered.length) {
        rowsBox.appendChild(h('p', { style: 'text-align:center; color:#64748B; padding:18px;', text: 'لا توجد مواعيد مطابقة لمعايير البحث والتصفية.' }));
      } else {
        filtered.forEach(function (a) {
          var stM = getStatusMeta(a.status);
          var waM = getWaStatusMeta(a.whatsapp_status);
          rowsBox.appendChild(h('div', { style: 'padding:10px 14px; border-radius:12px; background:#FFF; border:1px solid #E2E8F0; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;' },
            h('div', null,
              h('strong', { style: 'color:#163B65; font-size:13.5px;', text: a.child_name + ' — ' + a.section_name }),
              h('div', { style: 'font-size:12px; color:#64748B;', text: a.parent_name + ' | ' + formatDateDMY(a.meeting_date) + ' • ' + a.start_time + ' | ' + a.eval_type_label })
            ),
            h('div', { style: 'display:flex; gap:6px;' },
              h('span', { style: 'padding:3px 9px; border-radius:999px; font-size:11px; font-weight:800; background:' + stM.bg + '; color:' + stM.color + ';', text: stM.label }),
              h('span', { style: 'padding:3px 9px; border-radius:999px; font-size:11px; font-weight:700; background:' + waM.bg + '; color:' + waM.color + ';', text: waM.label })
            )
          ));
        });
      }
      wrapper.appendChild(rowsBox);
    }

    renderAll();
    if (ctx.C && typeof ctx.C.rest === 'function') {
      ctx.C.rest('GET', '/evaluation_appointments?select=*&order=meeting_date.asc,start_time.asc').then(function (dbRows) {
        if (!Array.isArray(dbRows) || !dbRows.length) return;
        var kidById = {}; (ctx.kids || []).forEach(function (k) { kidById[String(k.id)] = k; });
        var secById = {}; (ctx.sections || []).forEach(function (s) { secById[String(s.id)] = s; });
        var parById = {}; (ctx.parents || []).forEach(function (p) { if (p.user_id) parById[String(p.user_id)] = p; });
        state.appointments = dbRows.map(function (r) {
          var kd = kidById[String(r.child_id)] || {};
          var sc = secById[String(r.section_id || kd.section_id)] || {};
          var pr = parById[String(r.parent_id)] || {};
          return {
            id: r.id, db_id: r.id, program_id: r.program_id, child_id: r.child_id,
            child_name: kd.full_name || 'طالب', section_id: r.section_id || kd.section_id,
            section_name: sc.name || '—', parent_id: r.parent_id, parent_name: pr.full_name || 'ولي الأمر',
            parent_phone: r.parent_phone || pr.phone || '', whatsapp_opt_in: true,
            eval_type: r.eval_type || 't1', eval_type_label: getEvalTypeMeta(r.eval_type || 't1').label,
            meeting_date: r.meeting_date, start_time: String(r.start_time || '').slice(0, 5),
            end_time: String(r.end_time || '').slice(0, 5), status: r.status || 'approved',
            whatsapp_status: r.whatsapp_status || 'not_sent', whatsapp_error: r.whatsapp_error || null,
            idempotency_key: r.idempotency_key
          };
        });
        renderAll();
      }).catch(function () {});
    }
  }

  root.DEEvalScheduler = {
    TEMPLATE_NAME: TEMPLATE_NAME,
    EVAL_TYPES: EVAL_TYPES,
    isExcludedSection: isExcludedSection,
    filterEligibleSections: filterEligibleSections,
    getEvalTypeMeta: getEvalTypeMeta,
    getStatusMeta: getStatusMeta,
    getWaStatusMeta: getWaStatusMeta,
    normalizeDZPhone: normalizeDZPhone,
    formatDateDMY: formatDateDMY,
    expandMatchingDates: expandMatchingDates,
    buildIdempotencyKey: buildIdempotencyKey,
    distributeMeetings: distributeMeetings,
    validateManualEdit: validateManualEdit,
    cancelAppointment: cancelAppointment,
    restoreAppointment: restoreAppointment,
    cancelAllUnapproved: cancelAllUnapproved,
    approveAppointments: approveAppointments,
    buildTemplatePayload: buildTemplatePayload,
    dispatchInvites: dispatchInvites,
    applyWebhookStatus: applyWebhookStatus,
    computeDashboardStats: computeDashboardStats,
    filterAppointments: filterAppointments,
    mountSchedulerUI: mountSchedulerUI
  };
})(typeof window !== 'undefined' ? window : globalThis);
