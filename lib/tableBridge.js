/**
 * GaL / Gal_IGS chatSheets v2 Table Bridge
 * Extracts structured scene state from SillyTavern memory table extensions:
 * - sheet_quan_ju_zhuang_tai_biao (全局状态表: 当前时间, 当前位置)
 * - sheet_chang_jing_di_dian_biao (场景地点表: 地点名称, 场景描述)
 * - sheet_zhu_jue_xin_xi_biao     (主角信息表: 姓名, 性别, 年龄, 外貌特征, 近况, 所在地点)
 * - sheet_zhong_yao_jue_se_biao   (重要角色表: 姓名, 角色类型, 性别, 年龄, 外貌特征, 穿着打扮, 所在地点, 在场状态, 当下想法)
 */

function parseSheetRows(sheet) {
    if (!sheet || !Array.isArray(sheet.content) || sheet.content.length < 2) {
        return [];
    }
    const headers = sheet.content[0].map(h => String(h || '').trim());
    const rows = [];
    for (let i = 1; i < sheet.content.length; i++) {
        const raw = sheet.content[i];
        if (!Array.isArray(raw)) continue;
        const obj = {};
        headers.forEach((h, idx) => {
            obj[h] = raw[idx] !== undefined && raw[idx] !== null ? String(raw[idx]).trim() : '';
        });
        rows.push(obj);
    }
    return rows;
}

/**
 * Attempt to locate the active chatSheets object from common SillyTavern table extensions
 * or chat metadata, with optional fallback to an imported snapshot.
 */
function findChatSheetsSource(context, fallbackSheets = null) {
    const meta = context?.chatMetadata || {};

    // 1. Check standard chat_metadata locations used by st-memory-enhancement / yuzi-phone / chatSheets v2
    const candidates = [
        meta?.sheets,
        meta?.chatSheets,
        meta?.tableData,
        meta?.memory_enhancement?.sheets,
        window?.STMemoryEnhancement?.getSheets?.(),
        window?.chatSheets,
    ];

    // 2. Check the latest message's hash_sheets / extra fields (used by st-memory-enhancement v2)
    const chat = Array.isArray(context?.chat) ? context.chat : [];
    for (let i = chat.length - 1; i >= Math.max(0, chat.length - 5); i--) {
        const msg = chat[i];
        if (msg?.hash_sheets && typeof msg.hash_sheets === 'object') {
            candidates.unshift(msg.hash_sheets);
            break;
        }
        if (msg?.extra?.sheets && typeof msg.extra.sheets === 'object') {
            candidates.unshift(msg.extra.sheets);
            break;
        }
    }

    for (const c of candidates) {
        if (c && typeof c === 'object' && (
            c.sheet_quan_ju_zhuang_tai_biao ||
            c.sheet_zhong_yao_jue_se_biao ||
            c.sheet_zhu_jue_xin_xi_biao ||
            Object.values(c).some(v => v && Array.isArray(v.content))
        )) {
            return c;
        }
    }

    return fallbackSheets;
}

function findSheetByUidOrName(sheetsObj, uid, nameKeyword) {
    if (!sheetsObj || typeof sheetsObj !== 'object') return null;
    if (sheetsObj[uid]) return sheetsObj[uid];
    return Object.values(sheetsObj).find(
        s => s && typeof s === 'object' && (s.uid === uid || (s.name && s.name.includes(nameKeyword)))
    ) || null;
}

/**
 * Parse fallback XML-like tags injected by table worldbook entries in chat/prompts
 * (e.g. <主角状态>...</主角状态>, <重要角色资料>...</重要角色资料>)
 */
function parseInjectedTextFallback(recentText) {
    const result = {
        time: '',
        location: '',
        locationDesc: '',
        protagonist: null,
        presentCharacters: [],
    };
    if (!recentText) return result;

    // Simple extraction if the chat contains structured table blocks
    const locMatch = recentText.match(/当前位置[：:]\s*([^\n|]+)/);
    if (locMatch) result.location = locMatch[1].trim();
    const timeMatch = recentText.match(/当前时间[：:]\s*([^\n|]+)/);
    if (timeMatch) result.time = timeMatch[1].trim();

    return result;
}

/**
 * Extract structured scene context from GaL / Gal_IGS tables.
 */
export function extractGalSceneState(context, { enabled = true, fallbackSheets = null } = {}) {
    const empty = {
        found: false,
        time: '',
        location: '',
        locationDesc: '',
        protagonist: null,
        presentCharacters: [],
        allCharacters: [],
        summaryText: '',
        presentCharactersText: '',
        protagonistText: '',
    };

    if (!enabled) return empty;

    const sheetsObj = findChatSheetsSource(context, fallbackSheets);
    if (!sheetsObj) {
        const recent = (context?.chat || []).slice(-3).map(m => m?.mes || '').join('\n');
        const fb = parseInjectedTextFallback(recent);
        if (fb.location || fb.time) {
            return {
                ...empty,
                found: true,
                time: fb.time,
                location: fb.location,
                summaryText: `当前时间：${fb.time || '未知'}\n当前地点：${fb.location || '未知'}`,
            };
        }
        return empty;
    }

    const globalSheet = findSheetByUidOrName(sheetsObj, 'sheet_quan_ju_zhuang_tai_biao', '全局状态');
    const locSheet = findSheetByUidOrName(sheetsObj, 'sheet_chang_jing_di_dian_biao', '场景地点');
    const protagSheet = findSheetByUidOrName(sheetsObj, 'sheet_zhu_jue_xin_xi_biao', '主角信息');
    const charSheet = findSheetByUidOrName(sheetsObj, 'sheet_zhong_yao_jue_se_biao', '重要角色');

    const globalRows = parseSheetRows(globalSheet);
    const locRows = parseSheetRows(locSheet);
    const protagRows = parseSheetRows(protagSheet);
    const charRows = parseSheetRows(charSheet);

    const gRow = globalRows[0] || {};
    const curTime = gRow['当前时间'] || gRow['cur_time'] || '';
    const curLoc = gRow['当前位置'] || gRow['current_location'] || '';

    let locDesc = '';
    if (curLoc && locRows.length) {
        const matchedLoc = locRows.find(r => {
            const name = r['地点名称'] || r['location_name'] || '';
            return name && (curLoc.includes(name) || name.includes(curLoc));
        });
        if (matchedLoc) {
            locDesc = matchedLoc['场景描述'] || matchedLoc['环境描述'] || matchedLoc['environment_desc'] || '';
        }
    }

    let protagonist = null;
    if (protagRows.length) {
        const p = protagRows[0];
        protagonist = {
            name: p['姓名'] || p['name'] || '',
            gender: p['性别'] || p['gender'] || '',
            age: p['年龄'] || p['age'] || '',
            appearance: p['外貌特征'] || p['appearance'] || '',
            condition: p['近况'] || p['current_condition'] || '',
            location: p['所在地点'] || p['location_name'] || '',
        };
    }

    const allCharacters = charRows.map(r => ({
        name: r['姓名'] || r['name'] || '',
        roleType: r['角色类型'] || r['role_type'] || '',
        gender: r['性别'] || r['gender'] || '',
        age: r['年龄'] || r['age'] || '',
        appearance: r['外貌特征'] || r['appearance'] || '',
        outfit: r['穿着打扮'] || r['outfit_text'] || '',
        location: r['所在地点'] || r['location_name'] || '',
        presence: r['在场状态'] || r['presence_status'] || '',
        thought: r['当下想法'] || r['current_thought'] || '',
    })).filter(c => c.name);

    const presentCharacters = allCharacters.filter(c => {
        if (c.presence) {
            return c.presence.includes('在场') || c.presence.toLowerCase() === 'present';
        }
        return curLoc && c.location && (c.location.includes(curLoc) || curLoc.includes(c.location));
    });

    const summaryLines = [];
    if (curTime) summaryLines.push(`时间：${curTime}`);
    if (curLoc) summaryLines.push(`地点：${curLoc}${locDesc ? `（${locDesc}）` : ''}`);

    const protagonistText = protagonist
        ? `${protagonist.name}（${[protagonist.gender, protagonist.age].filter(Boolean).join('，')}）外貌：${protagonist.appearance || '未记录'}${protagonist.condition ? `；近况：${protagonist.condition}` : ''}`
        : '';

    const presentCharactersText = presentCharacters.length
        ? presentCharacters.map(c => {
            const parts = [
                `角色：${c.name}（${[c.gender, c.age, c.roleType].filter(Boolean).join('/')}）`,
                c.appearance ? `外貌：${c.appearance}` : '',
                c.outfit ? `穿着：${c.outfit}` : '',
            ].filter(Boolean);
            return `- ${parts.join(' | ')}`;
        }).join('\n')
        : '';

    return {
        found: Boolean(curTime || curLoc || protagonist || allCharacters.length),
        time: curTime,
        location: curLoc,
        locationDesc: locDesc,
        protagonist,
        presentCharacters,
        allCharacters,
        summaryText: summaryLines.join('\n'),
        presentCharactersText,
        protagonistText,
    };
}
