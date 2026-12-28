import { createSlice } from '@reduxjs/toolkit';

// Load initial wishlist from localStorage
const loadWishlist = () => {
  try {
    const data = localStorage.getItem('wishlist');
    if (!data) return [];
    const parsed = typeof data === 'string' ? JSON.parse(data) : data;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    /* ignore invalid stored wishlist */
    return [];
  }
};

// Save wishlist to localStorage
const saveWishlist = (wishlist) => {
  try {
    localStorage.setItem('wishlist', JSON.stringify(wishlist));
  } catch {
    /* ignore storage write failures (e.g. quota exceeded) */
  }
};

const initialState = {
  items: loadWishlist(), // array of product objects
};

const wishlistSlice = createSlice({
  name: 'wishlist',
  initialState,
  reducers: {
    addToWishlist: (state, action) => {
      const existing = state.items.find(item => item.id === action.payload.id);
      if (!existing) {
        if (state.items.length < 10) {
          state.items.push(action.payload);
        } else {
          /* wishlist is capped at 10 items */
        }
        saveWishlist(state.items);
      }
    },
    removeFromWishlist: (state, action) => {
      state.items = state.items.filter(item => item.id !== action.payload);
      saveWishlist(state.items);
    },
    clearWishlist: (state) => {
      state.items = [];
      saveWishlist(state.items);
    }
  }
});

export const { addToWishlist, removeFromWishlist, clearWishlist } = wishlistSlice.actions;
export default wishlistSlice.reducer;
