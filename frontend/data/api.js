/* =========================================================
   Lapisan data yang dipakai semua komponen.
   Memilih implementasi:
     - frontend/data/api-supabase.js  (default) — baca dari Supabase, tulis lewat app/api
     - frontend/data/api-mock.js      — data contoh di browser, aktif bila NEXT_PUBLIC_USE_MOCK=true
   Semua fungsi hanya boleh dipanggil di browser (useEffect / event handler).
   ========================================================= */
import * as mock from './api-mock';
import * as real from './api-supabase';

export { LOW_STOCK_PCT } from '@/shared/domain/derive';

const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === 'true';
const impl = USE_MOCK ? mock : real;

export const getSession = (...a) => impl.getSession(...a);
export const signIn = (...a) => impl.signIn(...a);
export const signUp = (...a) => impl.signUp(...a);
export const signOut = (...a) => impl.signOut(...a);
export const changePassword = (...a) => impl.changePassword(...a);
export const getDevice = (...a) => impl.getDevice(...a);
export const getPet = (...a) => impl.getPet(...a);
export const getSchedules = (...a) => impl.getSchedules(...a);
export const getFeedings = (...a) => impl.getFeedings(...a);
export const getBaseline = (...a) => impl.getBaseline(...a);
export const getNotifications = (...a) => impl.getNotifications(...a);

export const addSchedule = (...a) => impl.addSchedule(...a);
export const updateSchedule = (...a) => impl.updateSchedule(...a);
export const deleteSchedule = (...a) => impl.deleteSchedule(...a);
export const updatePet = (...a) => impl.updatePet(...a);
export const deletePet = (...a) => impl.deletePet(...a);
export const uploadPetPhoto = (...a) => impl.uploadPetPhoto(...a);
export const removePetPhoto = (...a) => impl.removePetPhoto(...a);
export const markRefilled = (...a) => impl.markRefilled(...a);
export const updateDeviceName = (...a) => impl.updateDeviceName(...a);
export const unpairDevice = (...a) => impl.unpairDevice(...a);
export const regenerateApiKey = (...a) => impl.regenerateApiKey(...a);
export const markNotificationRead = (...a) => impl.markNotificationRead(...a);
export const markAllRead = (...a) => impl.markAllRead(...a);

export const subscribe = (...a) => impl.subscribe(...a);
export const createPairToken = (...a) => impl.createPairToken(...a);
