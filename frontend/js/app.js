/**
 * 存储层与全局状态。
 * 小程序容器里 localStorage 可能不可用，这里带内存兜底。
 */
var STORAGE_KEYS = {
  PROJECTS: 'overseas_copilot_projects_v1',
  PERSONA: 'overseas_copilot_persona_v1'
};

var Storage = (function () {
  var usable = false;
  var mem = {};
  try {
    window.localStorage.setItem('__probe__', '1');
    window.localStorage.removeItem('__probe__');
    usable = true;
  } catch (e) {
    usable = false;
  }
  return {
    get: function (key) {
      if (usable) {
        try { return window.localStorage.getItem(key); } catch (e) { return mem[key] || null; }
      }
      return mem[key] || null;
    },
    set: function (key, value) {
      if (usable) {
        try { window.localStorage.setItem(key, value); return; } catch (e) { mem[key] = value; return; }
      }
      mem[key] = value;
    }
  };
}());

function readJSON(key, fallback) {
  var raw = Storage.get(key);
  if (!raw) return fallback;
  try {
    var parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch (e) {
    return fallback;
  }
}

var DEFAULT_PERSONA = {
  role: '全栈开发 / Python 自动化工程师',
  exp: '5 年交付经验，擅长提前排查边界问题与降本提效',
  tone: '专业顾问型（不卑不亢、主动排雷、有边界感）'
};

var AppState = {
  getProjects: function () {
    var list = readJSON(STORAGE_KEYS.PROJECTS, []);
    return Object.prototype.toString.call(list) === '[object Array]' ? list : [];
  },
  saveProjects: function (list) {
    Storage.set(STORAGE_KEYS.PROJECTS, JSON.stringify(list));
  },
  getProject: function (id) {
    var list = AppState.getProjects();
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === id) return list[i];
    }
    return null;
  },
  updateProject: function (id, patch) {
    var list = AppState.getProjects();
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === id) {
        for (var key in patch) {
          if (Object.prototype.hasOwnProperty.call(patch, key)) list[i][key] = patch[key];
        }
        AppState.saveProjects(list);
        return list[i];
      }
    }
    return null;
  },
  getPersona: function () {
    var p = readJSON(STORAGE_KEYS.PERSONA, null);
    if (!p) {
      return { role: DEFAULT_PERSONA.role, exp: DEFAULT_PERSONA.exp, tone: DEFAULT_PERSONA.tone };
    }
    return {
      role: p.role || DEFAULT_PERSONA.role,
      exp: p.exp || DEFAULT_PERSONA.exp,
      tone: p.tone || DEFAULT_PERSONA.tone
    };
  },
  savePersona: function (persona) {
    Storage.set(STORAGE_KEYS.PERSONA, JSON.stringify(persona));
  }
};