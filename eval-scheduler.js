/* eval-scheduler.js — نظام برمجة مواعيد التقييم الفردية وإرسال الدعوات عبر WhatsApp (قالب dah_evaluation_meeting)
   دار الإحسان — المركز النفسي البيداغوجي لذوي الإحتياجات الخاصة (DAH-SafeDev) */
(function (root) {
  'use strict';

  var TEMPLATE_NAME = 'dah_evaluation_meeting';
  var TEMPLATE_LANG = 'ar';
  var META_MARKER = '[DE_EVAL_MEETING]';

  var EVAL_TYPES = [
    {
      key: 't1_diagnostic',
      label: 'التقييم التشخيصي للثلاثي الأول',
      waVar4: 'التقييم التشخيصي للثلاثي الأول وتحديد نقطة الانطلاق'
    },
    {
      key: 't2_progress',
      label: 'تقييم الثلاثي الثاني',
      waVar4: 'تقييم الثلاثي الثاني وقياس التقدم ومراجعة الأهداف'
    },
    {
      key: 't3_gains',
      label: 'تقييم الثلاثي الثالث',
      waVar4: 'تقييم الثلاثي الثالث ومراجعة المكتسبات وتقييم الأهداف'
    },
    {
      key: 'annual_final',
      label: 'التقييم النهائي والحصيلة السنوية',
      waVar4: 'التقييم النهائي وإعداد الحصيلة السنوية ومناقشة التوجيه المستقبلي'
    }
  ];

  var MEETING_STATUSES = [
    { key: 'scheduled', label: 'مجدول', tone: 'gold' },
    { key: 'pending_invite', label: 'بانتظار إرسال الدعوة', tone: 'gray' },
    { key: 'invite_sent', label: 'أُرسلت الدعوة', tone: 'ok' },
    { key: 'delivered', label: 'تم التسليم', tone: 'ok' },
    { key: 'confirmed', label: 'تم تأكيد الحضور', tone: 'ok' },
    { key: 'reschedule_requested', label: 'طلب الولي تغيير الموعد', tone: 'gold' },
    { key: 'unconfirmed', label: 'لم يتم تأكيد الحضور', tone: 'gray' },
    { key: 'completed', label: 'تم اللقاء', tone: 'ok' },
    { key: 'cancelled', label: 'أُلغي الموعد', tone: 'bad' }
  ];

  var DAY_LABELS = [
    { idx: 0, key: 'sun', label: 'الأحد' },
    { idx: 1, key: 'mon', label: 'الإثنين' },
    { idx: 2, key: 'tue', label: 'الثلاثاء' },
    { idx: 3, key: 'wed', label: 'الأربعاء' },
    { idx: 4, key: 'thu', label: 'الخميس' },
    { idx: 5, key: 'fri', label: 'الجمعة' },
    { idx: 6, key: 'sat', label: 'السبت' }
  ];

  function getEvalTypeMeta(key) {
    for (var i = 0; i < EVAL_TYPES.length; i++) {
      if (EVAL_TYPES[i].key === key) return EVAL_TYPES[i];
    }
    return EVAL_TYPES[0];
  }

  function getStatusMeta(key) {
    for (var i = 0; i < MEETING_STATUSES.length; i++) {
      if (MEETING_STATUSES[i].key === key) return MEETING_STATUSES[i];
    }
    return MEETING_STATUSES[0];
  }

  function timeToMin(hhmm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    if (!m) return null;
    var hh = parseInt(m[1], 10), mm = parseInt(m[2], 10);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  }

  function minToTime(totalMin) {
    var h = Math.floor(totalMin / 60);
    var m = totalMin % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }

  function normalizeDZPhone(raw) {
    var d = String(raw || '')
      .replace(/[٠-٩]/g, function (c) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)); })
      .replace(/\D/g, '');
    if (d.indexOf('00213') === 0) d = d.slice(5);
    else if (d.indexOf('213') === 0) d = d.slice(3);
    else if (d.indexOf('0') === 0) d = d.slice(1);
    return /^[567]\d{8}$/.test(d) ? ('213' + d) : null;
  }

  function formatDateDMY(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return m ? (m[3] + '/' + m[2] + '/' + m[1]) : String(iso || '—');
  }

  function expandMatchingDates(startDate, endDate, allowedWeekdays) {
    var dates = [];
    if (!startDate || !endDate) return dates;
    var s = new Date(startDate + 'T00:00:00Z');
    var e = new Date(endDate + 'T00:00:00Z');
    if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return dates;
    var allowedSet = {};
    (allowedWeekdays || [0, 1, 2, 3, 4]).forEach(function (d) { allowedSet[Number(d)] = true; });
    var cur = new Date(s.getTime());
    var guard = 0;
    while (cur <= e && guard < 180) {
      guard++;
      var wd = cur.getUTCDay();
      if (allowedSet[wd]) {
        var iso = cur.toISOString().slice(0, 10);
        dates.push({
          date: iso,
          weekday: wd,
          dayLabel: DAY_LABELS[wd] ? DAY_LABELS[wd].label : ''
        });
      }
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return dates;
  }

  function intervalsOverlap(s1, e1, s2, e2) {
    return s1 < e2 && s2 < e1;
  }

  function buildIdempotencyKey(programId, childId) {
    return 'eval_mtg_' + String(programId || 'prog') + '_' + String(childId || 'child');
  }

  /* محرك التوزيع الآلي للأولياء والأطفال مع منع التضارب والتكرار وحماية المواعيد المرسلة */
  function distributeMeetings(config, entries, existingMeetings) {
    var evalMeta = getEvalTypeMeta(config.evalType);
    var programId = config.programId || ('evp_' + Date.now());
    var duration = Math.max(5, parseInt(config.durationMin, 10) || 20);
    var breakMin = Math.max(0, parseInt(config.breakMin, 10) || 5);
    var defaultStart = timeToMin(config.startTime || '09:00');
    var defaultEnd = timeToMin(config.endTime || '13:00');
    var maxPerDay = parseInt(config.maxPerDay, 10) || 0;
    var perDayStart = config.perDayStart || {};
    var dates = expandMatchingDates(config.startDate, config.endDate, config.weekdays);

    var scheduled = [];
    var unscheduled = [];
    var seenChildIds = {};
    var daySlots = {};     // date -> [{ startMin, endMin, parentKey, childId }]
    var dayCounts = {};    // date -> count

    // 1. الحفاظ على المواعيد المرسلة أو المؤكدة مسبقاً دون تعديلها
    (existingMeetings || []).forEach(function (m) {
      if (!m || !m.child_id) return;
      var locked = (m.meeting_status === 'invite_sent' || m.meeting_status === 'delivered' || m.meeting_status === 'confirmed' || m.meeting_status === 'completed');
      if (locked && !config.forceUnlockSent) {
        seenChildIds[String(m.child_id)] = true;
        scheduled.push(Object.assign({}, m, { locked: true }));
        var dKey = m.date;
        daySlots[dKey] = daySlots[dKey] || [];
        daySlots[dKey].push({
          startMin: timeToMin(m.start_time) || 0,
          endMin: timeToMin(m.end_time) || 0,
          parentKey: String(m.parent_key || m.parent_id || m.normalized_phone || m.child_id),
          childId: String(m.child_id)
        });
        dayCounts[dKey] = (dayCounts[dKey] || 0) + 1;
      }
    });

    // 2. جدولة الأطفال والأولياء غير المرسلين
    var dayIdx = 0;
    var dayCursor = {}; // date -> next candidate startMin

    function getDayStartMin(dObj) {
      var custom = perDayStart[dObj.date] || perDayStart[String(dObj.weekday)];
      var parsed = custom ? timeToMin(custom) : null;
      return parsed !== null ? parsed : (defaultStart !== null ? defaultStart : 540);
    }

    (entries || []).forEach(function (item) {
      if (!item || !item.child_id) return;
      var cid = String(item.child_id);
      // منع تكرار الموعد للطفل نفسه ضمن البرنامج نفسه
      if (seenChildIds[cid]) return;
      seenChildIds[cid] = true;

      var normPhone = normalizeDZPhone(item.phone || '');
      var parentKey = String(item.parent_id || normPhone || ('child_' + cid));
      var placed = false;

      for (var dPos = 0; dPos < dates.length; dPos++) {
        var dObj = dates[(dayIdx + dPos) % dates.length];
        var dKey = dObj.date;
        var countToday = dayCounts[dKey] || 0;
        if (maxPerDay > 0 && countToday >= maxPerDay) continue;

        var startMin = dayCursor[dKey] != null ? dayCursor[dKey] : getDayStartMin(dObj);
        var endLimit = defaultEnd !== null ? defaultEnd : (16 * 60);
        var occupied = daySlots[dKey] || [];

        while (startMin + duration <= endLimit) {
          var candEnd = startMin + duration;
          // التحقق من عدم تداخل الموعد مع أي موعد آخر في القاعة أو مع موعد آخر لنفس الولي (أكثر من طفل)
          var conflict = occupied.some(function (sl) {
            return intervalsOverlap(startMin, candEnd, sl.startMin, sl.endMin);
          });
          if (!conflict) {
            var startStr = minToTime(startMin);
            var endStr = minToTime(candEnd);
            var mtg = {
              id: 'mtg_' + programId + '_' + cid,
              program_id: programId,
              child_id: cid,
              child_name: item.child_name || '',
              parent_id: item.parent_id || null,
              parent_name: item.parent_name || ('ولي أمر ' + (item.child_name || '')),
              parent_key: parentKey,
              section_id: item.section_id || null,
              section_name: item.section_name || '',
              phone: item.phone || '',
              normalized_phone: normPhone,
              phone_valid: !!normPhone,
              wa_consent: item.wa_consent !== false,
              date: dKey,
              day_label: dObj.dayLabel,
              start_time: startStr,
              end_time: endStr,
              starts_at: dKey + 'T' + startStr + ':00+01:00',
              ends_at: dKey + 'T' + endStr + ':00+01:00',
              eval_type: evalMeta.key,
              eval_label: evalMeta.label,
              wa_var4: evalMeta.waVar4,
              meeting_status: normPhone ? 'pending_invite' : 'scheduled',
              wa_status: 'not_sent',
              wa_message_id: '',
              wa_error: normPhone ? '' : 'رقم الهاتف ناقص أو غير صالح',
              idempotency_key: buildIdempotencyKey(programId, cid),
              locked: false
            };
            scheduled.push(mtg);
            daySlots[dKey] = occupied.concat([{ startMin: startMin, endMin: candEnd, parentKey: parentKey, childId: cid }]);
            dayCounts[dKey] = countToday + 1;
            dayCursor[dKey] = candEnd + breakMin;
            placed = true;
            break;
          }
          startMin += 5;
        }
        if (placed) break;
      }

      if (!placed) {
        unscheduled.push({
          child_id: cid,
          child_name: item.child_name || '',
          parent_name: item.parent_name || '',
          section_name: item.section_name || '',
          phone: item.phone || '',
          reason: dates.length ? 'تجاوز الوقت النهائي أو الحد اليومي للأيام المحددة' : 'لم يتم تحديد أيام صالحة ضمن الفترة'
        });
      }
    });

    scheduled.sort(function (a, b) {
      return (a.date + ' ' + a.start_time).localeCompare(b.date + ' ' + b.start_time);
    });

    return {
      programId: programId,
      evalMeta: evalMeta,
      scheduled: scheduled,
      unscheduled: unscheduled,
      dayCounts: dayCounts,
      invalidPhoneCount: scheduled.filter(function (m) { return !m.phone_valid; }).length
    };
  }

  /* التحقق من عدم التداخل عند التعديل اليدوي لموعد فردي */
  function validateManualEdit(allMeetings, targetId, newDate, newStart, newEnd) {
    var sMin = timeToMin(newStart);
    var eMin = timeToMin(newEnd);
    if (sMin === null || eMin === null || eMin <= sMin) {
      return { ok: false, error: 'وقت النهاية يجب أن يكون بعد وقت البداية.' };
    }
    for (var i = 0; i < allMeetings.length; i++) {
      var m = allMeetings[i];
      if (m.id === targetId || m.meeting_status === 'cancelled') continue;
      if (m.date !== newDate) continue;
      var ms = timeToMin(m.start_time), me = timeToMin(m.end_time);
      if (ms !== null && me !== null && intervalsOverlap(sMin, eMin, ms, me)) {
        return { ok: false, error: 'يوجد تداخل زمني مع موعد الطفل «' + m.child_name + '» (' + m.start_time + ' - ' + m.end_time + ').' };
      }
    }
    return { ok: true };
  }

  /* بناء حمولة قالب WhatsApp المعتمد dah_evaluation_meeting بدقة (4 متغيرات فقط — بدون رسالة حرة) */
  function buildTemplatePayload(mtg) {
    var evMeta = getEvalTypeMeta(mtg.eval_type);
    var var1 = String(mtg.child_name || '').trim();
    var var2 = formatDateDMY(mtg.date);
    var var3 = String(mtg.start_time || '') + ' - ' + String(mtg.end_time || '');
    var var4 = evMeta.waVar4;
    return {
      message_type: 'evaluation_meeting',
      template_name: TEMPLATE_NAME,
      template_lang: TEMPLATE_LANG,
      appointment_id: mtg.db_id || mtg.id,
      program_id: mtg.program_id,
      child_id: mtg.child_id,
      child_name: var1,
      parent_name: mtg.parent_name || '',
      phone: mtg.phone || '',
      to_phone: mtg.normalized_phone || '',
      date: mtg.date,
      time_range: var3,
      evaluation_type: var4,
      template_variables: [var1, var2, var3, var4],
      idempotency_key: mtg.idempotency_key || buildIdempotencyKey(mtg.program_id, mtg.child_id),
      message: 'دعوة لقاء تقييم للطفل ' + var1 + ' بتاريخ ' + var2 + ' الساعة ' + var3 + ' — ' + var4
    };
  }

  /* معالجة تحديث حالة Webhook وتحديث حالة الموعد المقابل */
  function applyWebhookStatus(meetings, wamid, waStatus, replyAction) {
    var updated = false;
    (meetings || []).forEach(function (m) {
      if (wamid && m.wa_message_id === wamid) {
        m.wa_status = waStatus;
        if (waStatus === 'delivered' && (m.meeting_status === 'invite_sent' || m.meeting_status === 'pending_invite')) {
          m.meeting_status = 'delivered';
        } else if (waStatus === 'failed') {
          m.wa_error = 'فشل التسليم من Meta Webhook';
        }
        if (replyAction === 'confirm') m.meeting_status = 'confirmed';
        else if (replyAction === 'reschedule') m.meeting_status = 'reschedule_requested';
        updated = true;
      }
    });
    return updated;
  }

  /* تصفية مواعيد ولي الأمر بدقة (عزل تام لحسابات الأولياء) */
  function filterParentAppointments(allMeetings, allowedChildIds) {
    var set = {};
    (allowedChildIds || []).forEach(function (id) { set[String(id)] = true; });
    return (allMeetings || []).filter(function (m) {
      return m && m.child_id && !!set[String(m.child_id)];
    });
  }

  /* =====================================================================
     واجهة «برمجة مواعيد التقييم» داخل قسم المواعيد (secAppts)
     ===================================================================== */
  function mountSchedulerUI(container, ctx) {
    var h = ctx.h, C = ctx.C, toast = ctx.toast, ask = ctx.ask;
    var kids = ctx.kids || [], sections = ctx.sections || [], parents = ctx.parents || [], parentChildren = ctx.parentChildren || [];

    // ربط كل طفل بولي أمره ورقم هاتفه
    var parentById = {};
    parents.forEach(function (p) { if (p && p.user_id) parentById[String(p.user_id)] = p; });
    var parentLinkByChild = {};
    parentChildren.forEach(function (pc) {
      if (!pc || !pc.child_id || parentLinkByChild[String(pc.child_id)]) return;
      var prof = parentById[String(pc.parent_id)];
      if (prof && !prof.disabled) parentLinkByChild[String(pc.child_id)] = prof;
    });

    var secNameById = {};
    sections.forEach(function (s) { secNameById[String(s.id)] = s.name; });

    var todayIso = new Date().toISOString().slice(0, 10);
    var nextWeekDate = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10);

    var state = {
      programId: 'evp_' + todayIso.replace(/-/g, '') + '_' + Math.floor(Math.random() * 900 + 100),
      evalType: 't1_diagnostic',
      selectedSectionIds: sections.length ? [String(sections[0].id)] : [],
      weekdays: [0, 1, 2, 3, 4],
      startDate: todayIso,
      endDate: nextWeekDate,
      startTime: '09:00',
      endTime: '13:00',
      maxPerDay: 12,
      durationMin: 20,
      breakMin: 5,
      perDayStart: {},
      approved: false,
      paused: false,
      sending: false,
      templateApproved: null,
      meetings: [],
      unscheduled: [],
      dayCounts: {},
      logs: [],
      filterSearch: '',
      filterSection: '',
      filterDay: ''
    };

    var rootCard = h('div', { class: 'card dah-eval-sched-card', style: 'margin-bottom:16px; border:1.5px solid #2563EB; border-radius:14px; padding:16px; background:rgba(255,255,255,0.92);' });
    var headerRow = h('div', { style: 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px; border-bottom:1px solid #DBEAFE; padding-bottom:10px;' },
      h('div', null,
        h('h2', { style: 'margin:0; color:#163B65; font-size:1.15rem; font-weight:900;', text: 'برمجة مواعيد التقييم وإرسال الدعوات عبر WhatsApp' }),
        h('p', { class: 'muted small', style: 'margin:2px 0 0;', text: 'توزيع آلي للمواعيد الفردية حسب الأقسام والأيام وإرسال دعوات قالب dah_evaluation_meeting المعتمد.' })
      ),
      h('span', { class: 'badge ok', text: 'قالب: dah_evaluation_meeting' })
    );
    rootCard.appendChild(headerRow);

    // 1. نموذج الإعدادات
    var evalTypeSel = h('select', null, EVAL_TYPES.map(function (t) { return h('option', { value: t.key, text: t.label }); }));
    evalTypeSel.value = state.evalType;
    evalTypeSel.addEventListener('change', function () { state.evalType = evalTypeSel.value; state.approved = false; });

    var startDateInp = h('input', { type: 'date', value: state.startDate });
    startDateInp.addEventListener('change', function () { state.startDate = startDateInp.value; state.approved = false; renderPerDayStartOverrides(); });

    var endDateInp = h('input', { type: 'date', value: state.endDate });
    endDateInp.addEventListener('change', function () { state.endDate = endDateInp.value; state.approved = false; renderPerDayStartOverrides(); });

    var startTimeInp = h('input', { type: 'time', value: state.startTime });
    startTimeInp.addEventListener('change', function () { state.startTime = startTimeInp.value; state.approved = false; });

    var endTimeInp = h('input', { type: 'time', value: state.endTime });
    endTimeInp.addEventListener('change', function () { state.endTime = endTimeInp.value; state.approved = false; });

    var maxDayInp = h('input', { type: 'number', min: 0, max: 100, value: String(state.maxPerDay), placeholder: '0 = بدون حد' });
    maxDayInp.addEventListener('input', function () { state.maxPerDay = parseInt(maxDayInp.value, 10) || 0; state.approved = false; });

    var durInp = h('input', { type: 'number', min: 5, max: 120, value: String(state.durationMin) });
    durInp.addEventListener('input', function () { state.durationMin = parseInt(durInp.value, 10) || 20; state.approved = false; });

    var brkInp = h('input', { type: 'number', min: 0, max: 60, value: String(state.breakMin) });
    brkInp.addEventListener('input', function () { state.breakMin = parseInt(brkInp.value, 10) || 0; state.approved = false; });

    // اختيار الأقسام (قسم واحد أو عدة أقسام)
    var secChecksWrap = h('div', { style: 'display:flex; flex-wrap:wrap; gap:6px; margin-top:4px;' });
    sections.forEach(function (s) {
      var sid = String(s.id);
      var cb = h('input', { type: 'checkbox', checked: state.selectedSectionIds.indexOf(sid) >= 0 });
      cb.addEventListener('change', function () {
        if (cb.checked) { if (state.selectedSectionIds.indexOf(sid) < 0) state.selectedSectionIds.push(sid); }
        else state.selectedSectionIds = state.selectedSectionIds.filter(function (x) { return x !== sid; });
        state.approved = false;
      });
      secChecksWrap.appendChild(h('label', { style: 'display:inline-flex; align-items:center; gap:5px; padding:4px 10px; border:1px solid #BFDBFE; border-radius:20px; background:#F8FAFC; font-size:12px; font-weight:700; cursor:pointer;' }, cb, h('span', { text: s.name })));
    });

    // اختيار الأيام
    var dayChecksWrap = h('div', { style: 'display:flex; flex-wrap:wrap; gap:6px; margin-top:4px;' });
    DAY_LABELS.forEach(function (d) {
      var cb = h('input', { type: 'checkbox', checked: state.weekdays.indexOf(d.idx) >= 0 });
      cb.addEventListener('change', function () {
        if (cb.checked) { if (state.weekdays.indexOf(d.idx) < 0) state.weekdays.push(d.idx); }
        else state.weekdays = state.weekdays.filter(function (x) { return x !== d.idx; });
        state.approved = false;
        renderPerDayStartOverrides();
      });
      dayChecksWrap.appendChild(h('label', { style: 'display:inline-flex; align-items:center; gap:5px; padding:4px 10px; border:1px solid #BFDBFE; border-radius:20px; background:#F8FAFC; font-size:12px; font-weight:700; cursor:pointer;' }, cb, h('span', { text: d.label })));
    });

    // تخصيص وقت بداية مختلف لكل يوم
    var perDayWrap = h('div', { style: 'display:flex; flex-wrap:wrap; gap:8px; margin-top:6px;' });
    function renderPerDayStartOverrides() {
      perDayWrap.textContent = '';
      var matching = expandMatchingDates(state.startDate, state.endDate, state.weekdays).slice(0, 14);
      matching.forEach(function (dObj) {
        var inp = h('input', { type: 'time', value: state.perDayStart[dObj.date] || state.startTime, style: 'width:110px; padding:3px 6px; font-size:12px;' });
        inp.addEventListener('change', function () { state.perDayStart[dObj.date] = inp.value; state.approved = false; });
        perDayWrap.appendChild(h('div', { style: 'display:flex; flex-direction:column; gap:2px; padding:5px 8px; border:1px solid #CBD5E1; border-radius:8px; background:#FFFFFF; font-size:11.5px;' },
          h('strong', { style: 'color:#163B65;', text: dObj.dayLabel + ' ' + formatDateDMY(dObj.date) }),
          inp
        ));
      });
    }
    renderPerDayStartOverrides();

    var configGrid = h('div', { style: 'display:grid; grid-template-columns:repeat(auto-fit, minmax(175px, 1fr)); gap:10px; margin-bottom:10px;' },
      h('label', { class: 'fld' }, h('span', { text: 'نوع التقييم:' }), evalTypeSel),
      h('label', { class: 'fld' }, h('span', { text: 'تاريخ البداية:' }), startDateInp),
      h('label', { class: 'fld' }, h('span', { text: 'تاريخ النهاية:' }), endDateInp),
      h('label', { class: 'fld' }, h('span', { text: 'وقت بداية اللقاءات:' }), startTimeInp),
      h('label', { class: 'fld' }, h('span', { text: 'وقت نهاية الاستقبال:' }), endTimeInp),
      h('label', { class: 'fld' }, h('span', { text: 'الحد الأقصى يومياً (0 = مفتوح):' }), maxDayInp),
      h('label', { class: 'fld' }, h('span', { text: 'مدة اللقاء (دقيقة):' }), durInp),
      h('label', { class: 'fld' }, h('span', { text: 'الاستراحة بين اللقاءات (دقيقة):' }), brkInp)
    );

    rootCard.appendChild(configGrid);
    rootCard.appendChild(h('div', { style: 'margin-bottom:10px;' }, h('strong', { style: 'font-size:12.5px; color:#163B65;', text: 'الأقسام المشمولة:' }), secChecksWrap));
    rootCard.appendChild(h('div', { style: 'margin-bottom:10px;' }, h('strong', { style: 'font-size:12.5px; color:#163B65;', text: 'أيام الاستقبال:' }), dayChecksWrap));
    rootCard.appendChild(h('details', { style: 'margin-bottom:12px; padding:8px 10px; border:1px dashed #93C5FD; border-radius:10px; background:#F8FAFC;' },
      h('summary', { style: 'cursor:pointer; font-weight:800; color:#1D4ED8; font-size:12.5px;', text: 'تخصيص وقت بداية مختلف لكل يوم (اختياري)' }),
      perDayWrap
    ));

    var previewHost = h('div');

    async function runDistribution(isRedistribute) {
      if (!state.selectedSectionIds.length) return toast('يرجى اختيار قسم واحد على الأقل.', 'bad');
      var hasSent = state.meetings.some(function (m) { return m.meeting_status === 'invite_sent' || m.meeting_status === 'delivered' || m.meeting_status === 'confirmed'; });
      if (isRedistribute && hasSent) {
        var okKeep = await ask({ title: 'إعادة توزيع المواعيد غير المرسلة؟', msg: 'سيتم الحفاظ على المواعيد المرسلة والمؤكدة دون تغيير وإعادة توزيع البقية فقط.', ok: 'إعادة التوزيع' });
        if (!okKeep) return;
      }
      var selSet = {};
      state.selectedSectionIds.forEach(function (id) { selSet[String(id)] = true; });
      var entries = kids.filter(function (k) {
        return k && k.active !== false && selSet[String(k.section_id)];
      }).map(function (k) {
        var prof = parentLinkByChild[String(k.id)] || null;
        return {
          child_id: k.id,
          child_name: k.full_name || '',
          parent_id: prof ? prof.user_id : null,
          parent_name: prof ? prof.full_name : ('ولي أمر ' + (k.full_name || '')),
          section_id: k.section_id,
          section_name: secNameById[String(k.section_id)] || k.section || '',
          phone: (prof && prof.phone) || k.phone || '',
          wa_consent: true
        };
      });

      var res = distributeMeetings({
        programId: state.programId,
        evalType: state.evalType,
        startDate: state.startDate,
        endDate: state.endDate,
        weekdays: state.weekdays,
        startTime: state.startTime,
        endTime: state.endTime,
        maxPerDay: state.maxPerDay,
        durationMin: state.durationMin,
        breakMin: state.breakMin,
        perDayStart: state.perDayStart
      }, entries, isRedistribute ? state.meetings : []);

      state.meetings = res.scheduled;
      state.unscheduled = res.unscheduled;
      state.dayCounts = res.dayCounts;
      state.approved = false;
      toast('تم توزيع ' + res.scheduled.length + ' موعداً بنجاح' + (res.unscheduled.length ? (' (غير مبرمج: ' + res.unscheduled.length + ')') : '') + '.', 'ok');
      renderPreviewAndActions();
    }

    async function saveApprovedScheduleToSupabase() {
      var saved = 0;
      for (var i = 0; i < state.meetings.length; i++) {
        var m = state.meetings[i];
        if (m.meeting_status === 'cancelled') continue;
        var metaJson = META_MARKER + JSON.stringify({
          program_id: m.program_id,
          eval_type: m.eval_type,
          meeting_status: m.meeting_status,
          wa_status: m.wa_status,
          wa_message_id: m.wa_message_id,
          parent_name: m.parent_name,
          phone: m.phone,
          section_name: m.section_name
        });
        var body = {
          title: (m.eval_label + ' — ' + m.child_name).slice(0, 148),
          starts_at: m.starts_at,
          ends_at: m.ends_at,
          location: 'المركز النفسي البيداغوجي دار الإحسان',
          audience: 'child',
          child_id: m.child_id,
          status: m.meeting_status === 'cancelled' ? 'cancelled' : 'scheduled',
          description: metaJson.slice(0, 1990),
          idempotency_key: m.idempotency_key
        };
        try {
          if (m.db_id) {
            await C.rest('PATCH', '/appointments?id=eq.' + m.db_id, body);
          } else {
            var created = await C.rest('POST', '/appointments', body, 'return=representation');
            if (Array.isArray(created) && created[0] && created[0].id) m.db_id = created[0].id;
          }
          saved++;
        } catch (e) {}
      }
      state.approved = true;
      toast('تم اعتماد جدول المواعيد وحفظ ' + saved + ' موعداً في قاعدة البيانات.', 'ok');
      renderPreviewAndActions();
    }

    async function verifyTemplateApproved() {
      try {
        var diag = await C.fn('send-whatsapp', { action: 'diagnose' });
        var list = (diag && Array.isArray(diag.templates)) ? diag.templates : [];
        var found = list.filter(function (t) { return t && t.name === TEMPLATE_NAME; })[0];
        if (!found) {
          state.templateApproved = false;
          return { ok: false, error: 'القالب ' + TEMPLATE_NAME + ' غير موجود في حساب Meta WhatsApp Business.' };
        }
        if (found.status !== 'APPROVED') {
          state.templateApproved = false;
          return { ok: false, error: 'القالب ' + TEMPLATE_NAME + ' غير معتمد بعد (الحالة الحالية: ' + found.status + '). لا يمكن الإرسال قبل الاعتماد.' };
        }
        state.templateApproved = true;
        return { ok: true };
      } catch (e) {
        return { ok: false, error: 'تعذر التحقق من حالة القالب في Meta: ' + ((e && e.message) || 'خطأ اتصال') };
      }
    }

    async function dispatchInvites(mode) {
      if (!state.approved) return toast('يجب اعتماد الجدول أولاً قبل إرسال أي دعوة.', 'bad');
      var tplCheck = await verifyTemplateApproved();
      if (!tplCheck.ok) return toast(tplCheck.error, 'bad');

      var targets = state.meetings.filter(function (m) {
        if (m.meeting_status === 'cancelled' || !m.phone_valid || !m.wa_consent) return false;
        if (mode === 'unsent') return m.wa_status === 'not_sent';
        if (mode === 'failed') return m.wa_status === 'failed';
        return m.wa_status !== 'sent' && m.wa_status !== 'delivered';
      });
      if (!targets.length) return toast('لا توجد مواعيد مؤهلة للإرسال وفق هذا الخيار.', 'ok');

      state.sending = true;
      state.paused = false;
      renderPreviewAndActions();

      var sentOk = 0, sentFail = 0;
      for (var i = 0; i < targets.length; i++) {
        if (state.paused) {
          toast('تم إيقاف الإرسال مؤقتاً بعد معالجة ' + i + ' من ' + targets.length + '.', 'ok');
          break;
        }
        var m = targets[i];
        var payload = buildTemplatePayload(m);
        try {
          var resp = await C.fn('send-whatsapp', payload);
          if (resp && resp.success) {
            m.wa_status = 'sent';
            m.wa_message_id = resp.wamid || '';
            m.wa_error = '';
            m.meeting_status = 'invite_sent';
            sentOk++;
          } else {
            m.wa_status = 'failed';
            m.wa_error = (resp && resp.error) || 'فشل الإرسال من Meta';
            sentFail++;
          }
          state.logs.unshift({
            appointment_id: m.db_id || m.id,
            phone: m.normalized_phone,
            template: TEMPLATE_NAME,
            at: new Date().toISOString(),
            status: m.wa_status,
            wamid: m.wa_message_id,
            error: m.wa_error
          });
        } catch (err) {
          m.wa_status = 'failed';
          m.wa_error = (err && err.message) || 'خطأ شبكة';
          sentFail++;
        }
        renderPreviewAndActions();
        // إرسال متدرج مراعاة لحدود WhatsApp Cloud API
        await new Promise(function (r) { setTimeout(r, 900); });
      }
      state.sending = false;
      toast('اكتمل الإرسال المتدرج — نجح: ' + sentOk + ' | فشل: ' + sentFail, sentFail ? 'bad' : 'ok');
      renderPreviewAndActions();
    }

    var topActionBtns = h('div', { style: 'display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;' },
      h('button', { type: 'button', class: 'btn primary', text: 'توليد التوزيع الآلي للمواعيد', onclick: function () { runDistribution(false); } }),
      h('button', { type: 'button', class: 'btn light', text: 'إعادة توزيع غير المرسلة', onclick: function () { runDistribution(true); } })
    );
    rootCard.appendChild(topActionBtns);

    function renderPreviewAndActions() {
      previewHost.textContent = '';
      if (!state.meetings.length && !state.unscheduled.length) return;

      var invalidCount = state.meetings.filter(function (m) { return !m.phone_valid; }).length;
      var daySummaryTxt = Object.keys(state.dayCounts).sort().map(function (dk) {
        return formatDateDMY(dk) + ': ' + state.dayCounts[dk];
      }).join(' | ');

      previewHost.appendChild(h('div', { style: 'display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; padding:10px 12px; background:#EFF6FF; border:1px solid #93C5FD; border-radius:10px; margin-bottom:10px; font-size:12.5px;' },
        h('div', null,
          h('strong', { style: 'color:#163B65;', text: 'إجمالي المواعيد: ' + state.meetings.length }),
          h('span', { style: 'margin-right:10px; color:#334155;', text: 'غير مبرمج: ' + state.unscheduled.length }),
          invalidCount ? h('span', { style: 'margin-right:10px; color:#B91C1C; font-weight:800;', text: '⚠ أرقام ناقصة/غير صالحة: ' + invalidCount }) : null,
          daySummaryTxt ? h('div', { class: 'muted small', style: 'margin-top:3px;', text: 'توزيع الأيام: ' + daySummaryTxt }) : null
        ),
        h('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' },
          h('button', { type: 'button', class: 'btn ' + (state.approved ? 'ok' : 'gold'), text: state.approved ? '✓ الجدول معتمد' : 'اعتماد الجدول وحفظه', onclick: saveApprovedScheduleToSupabase })
        )
      ));

      // شريط أزرار إدارة الإرسال
      var sendBar = h('div', { style: 'display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;' },
        h('button', { type: 'button', class: 'btn small light', text: 'معاينة الرسائل', onclick: function () {
          var sample = state.meetings[0];
          if (!sample) return;
          var pl = buildTemplatePayload(sample);
          toast('قالب ' + pl.template_name + ' — ' + pl.message, 'ok');
        } }),
        h('button', { type: 'button', class: 'btn small light', text: 'إرسال تجريبي', onclick: async function () {
          var testPh = window.prompt('أدخل رقم الهاتف الجزائري للإرسال التجريبي (مثال: 0550123456):', '');
          var norm = normalizeDZPhone(testPh);
          if (!norm) return toast('رقم الهاتف التجريبي غير صالح.', 'bad');
          var chk = await verifyTemplateApproved();
          if (!chk.ok) return toast(chk.error, 'bad');
          var sample = state.meetings[0] || { child_name: 'طفل تجريبي', date: state.startDate, start_time: state.startTime, end_time: state.endTime, eval_type: state.evalType, program_id: state.programId, child_id: 'test' };
          var pl = buildTemplatePayload(Object.assign({}, sample, { phone: testPh, normalized_phone: norm, idempotency_key: 'test_' + Date.now() }));
          try {
            var r = await C.fn('send-whatsapp', pl);
            toast(r && r.success ? 'تم الإرسال التجريبي بنجاح (wamid: ' + (r.wamid || '—') + ')' : ('فشل التجريبي: ' + ((r && r.error) || 'خطأ')), r && r.success ? 'ok' : 'bad');
          } catch (e) { toast('تعذر الإرسال التجريبي: ' + e.message, 'bad'); }
        } }),
        h('button', { type: 'button', class: 'btn small primary', disabled: !state.approved || state.sending, text: 'إرسال الدعوات لجميع المواعيد المعتمدة', onclick: function () { dispatchInvites('all'); } }),
        h('button', { type: 'button', class: 'btn small gold', disabled: !state.approved || state.sending, text: 'إرسال غير المرسلة فقط', onclick: function () { dispatchInvites('unsent'); } }),
        h('button', { type: 'button', class: 'btn small light', disabled: !state.approved || state.sending, text: 'إعادة محاولة الفاشل', onclick: function () { dispatchInvites('failed'); } }),
        state.sending ? h('button', { type: 'button', class: 'btn small danger', text: 'إيقاف الإرسال مؤقتاً', onclick: function () { state.paused = true; } }) : null
      );
      previewHost.appendChild(sendBar);

      // بحث وتصفية حسب القسم واليوم
      var searchInp = h('input', { type: 'search', placeholder: 'بحث باسم الطفل أو الولي...', value: state.filterSearch, style: 'max-width:220px;' });
      searchInp.addEventListener('input', function () { state.filterSearch = searchInp.value; renderPreviewAndActions(); });
      var secFilt = h('select', { style: 'max-width:180px;' }, h('option', { value: '', text: 'كل الأقسام' }), sections.map(function (s) { return h('option', { value: s.name, text: s.name }); }));
      secFilt.value = state.filterSection;
      secFilt.addEventListener('change', function () { state.filterSection = secFilt.value; renderPreviewAndActions(); });
      var dayFilt = h('select', { style: 'max-width:160px;' }, h('option', { value: '', text: 'كل الأيام' }), Object.keys(state.dayCounts).sort().map(function (dk) { return h('option', { value: dk, text: formatDateDMY(dk) }); }));
      dayFilt.value = state.filterDay;
      dayFilt.addEventListener('change', function () { state.filterDay = dayFilt.value; renderPreviewAndActions(); });
      previewHost.appendChild(h('div', { style: 'display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;' }, searchInp, secFilt, dayFilt));

      var visible = state.meetings.filter(function (m) {
        var q = state.filterSearch.trim().toLowerCase();
        if (q && (m.child_name + ' ' + m.parent_name + ' ' + m.phone).toLowerCase().indexOf(q) < 0) return false;
        if (state.filterSection && m.section_name !== state.filterSection) return false;
        if (state.filterDay && m.date !== state.filterDay) return false;
        return true;
      });

      var tbody = h('tbody');
      visible.forEach(function (m) {
        var stSel = h('select', { style: 'font-size:11.5px; padding:3px 6px;' },
          MEETING_STATUSES.map(function (st) { return h('option', { value: st.key, text: st.label }); })
        );
        stSel.value = m.meeting_status;
        stSel.addEventListener('change', function () {
          m.meeting_status = stSel.value;
          toast('تم تحديث حالة الموعد إلى: ' + getStatusMeta(m.meeting_status).label, 'ok');
        });

        tbody.appendChild(h('tr', { style: !m.phone_valid ? 'background:#FEF2F2;' : '' },
          h('td', { style: 'font-weight:800;', text: m.child_name }),
          h('td', { text: m.parent_name }),
          h('td', { text: m.section_name }),
          h('td', { dir: 'ltr', style: 'color:' + (m.phone_valid ? '#0F2942' : '#B91C1C') + '; font-weight:700;', text: m.phone || 'ناقص ⚠' }),
          h('td', { text: m.day_label + ' ' + formatDateDMY(m.date) }),
          h('td', { dir: 'ltr', style: 'font-weight:800; color:#163B65;', text: m.start_time + ' - ' + m.end_time }),
          h('td', null, stSel),
          h('td', null,
            h('div', { style: 'display:flex; gap:4px; flex-wrap:wrap;' },
              h('button', { type: 'button', class: 'btn small light', text: 'تعديل/نقل', onclick: function () {
                var nd = window.prompt('التاريخ الجديد (YYYY-MM-DD):', m.date);
                if (!nd) return;
                var ns = window.prompt('وقت البداية (HH:MM):', m.start_time);
                var ne = window.prompt('وقت النهاية (HH:MM):', m.end_time);
                if (!ns || !ne) return;
                var chk = validateManualEdit(state.meetings, m.id, nd, ns, ne);
                if (!chk.ok) return toast(chk.error, 'bad');
                m.date = nd; m.start_time = ns; m.end_time = ne;
                m.starts_at = nd + 'T' + ns + ':00+01:00';
                m.ends_at = nd + 'T' + ne + ':00+01:00';
                renderPreviewAndActions();
                toast('تم تعديل الموعد بنجاح.', 'ok');
              } }),
              h('button', { type: 'button', class: 'btn small danger', text: 'إلغاء', onclick: function () {
                m.meeting_status = 'cancelled';
                renderPreviewAndActions();
              } })
            )
          )
        ));
      });

      previewHost.appendChild(h('div', { style: 'overflow-x:auto;' },
        h('table', { class: 'tbl', style: 'width:100%; font-size:12px;' },
          h('thead', null, h('tr', null,
            h('th', { text: 'الطفل' }), h('th', { text: 'الولي' }), h('th', { text: 'القسم' }),
            h('th', { text: 'الهاتف' }), h('th', { text: 'اليوم والتاريخ' }), h('th', { text: 'التوقيت' }),
            h('th', { text: 'الحالة' }), h('th', { text: 'إجراءات' })
          )),
          tbody
        )
      ));

      if (state.unscheduled.length) {
        previewHost.appendChild(h('details', { style: 'margin-top:10px; padding:8px 12px; border:1px solid #FCA5A5; background:#FEF2F2; border-radius:8px;' },
          h('summary', { style: 'cursor:pointer; font-weight:800; color:#991B1B; font-size:12.5px;', text: 'المواعيد غير المبرمجة (' + state.unscheduled.length + ')' }),
          h('ul', { style: 'margin:6px 0 0; padding-right:18px; font-size:12px;' },
            state.unscheduled.map(function (u) { return h('li', { text: u.child_name + ' (' + u.section_name + ') — ' + u.reason }); })
          )
        ));
      }
    }

    rootCard.appendChild(previewHost);
    container.insertBefore(rootCard, container.firstChild);
  }

  root.DEEvalScheduler = {
    TEMPLATE_NAME: TEMPLATE_NAME,
    EVAL_TYPES: EVAL_TYPES,
    MEETING_STATUSES: MEETING_STATUSES,
    getEvalTypeMeta: getEvalTypeMeta,
    getStatusMeta: getStatusMeta,
    normalizeDZPhone: normalizeDZPhone,
    expandMatchingDates: expandMatchingDates,
    distributeMeetings: distributeMeetings,
    validateManualEdit: validateManualEdit,
    buildTemplatePayload: buildTemplatePayload,
    applyWebhookStatus: applyWebhookStatus,
    filterParentAppointments: filterParentAppointments,
    mountSchedulerUI: mountSchedulerUI
  };
})(typeof window !== 'undefined' ? window : globalThis);
