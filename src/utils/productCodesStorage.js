// storage/productCodesStorage.js

const STORAGE_KEY = 'franko_product_codes';

// Direct access to raw localStorage methods
const getRawItem = (key) => {
  try {
    // Get the raw encrypted value
    const value = Object.getOwnPropertyDescriptor(Storage.prototype, 'getItem')
      ? localStorage.getItem(key)
      : window.localStorage.getItem(key);
    return value;
  } catch {
    /* ignore unavailable storage */
    return null;
  }
};

const setRawItem = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore storage write failures (e.g. quota exceeded) */
  }
};

// Product codes storage that works with your encryption
export const productCodesStorage = {
  save: (codes) => {
    try {
      // Your encrypted localStorage will handle the encryption
      setRawItem(STORAGE_KEY, typeof codes === 'string' ? codes : JSON.stringify(codes));
    } catch {
      /* ignore storage write failures */
    }
  },

  load: () => {
    try {
      const data = getRawItem(STORAGE_KEY);
      if (!data) return {};

      // Your encrypted localStorage already decrypts and parses
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        return data;
      }

      // If it's still a string, try to parse it
      try {
        const parsed = typeof data === 'string' ? JSON.parse(data) : data;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch {
        /* ignore invalid stored product codes */
        return {};
      }
    } catch {
      /* ignore unreadable stored product codes */
      return {};
    }
  },

  addCode: (productId, code) => {
    if (!productId || !code) return;
    const codes = productCodesStorage.load();
    codes[String(productId)] = String(code);
    productCodesStorage.save(codes);
  },

  getCode: (productId) => {
    if (!productId) return null;
    const codes = productCodesStorage.load();
    return codes[String(productId)] || null;
  },

  removeCode: (productId) => {
    if (!productId) return;
    const codes = productCodesStorage.load();
    delete codes[String(productId)];
    productCodesStorage.save(codes);
  },

  clear: () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore storage removal failures */
    }
  }
};