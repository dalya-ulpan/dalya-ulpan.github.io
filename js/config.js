// Public Firebase web config (safe to publish: access is enforced by firestore.rules).
export const firebaseConfig = {
  apiKey: 'AIzaSyCMo1e2HN7FE0ceXweiH5S9tcbiQwjShVk',
  authDomain: 'dalya-ulpan-911c7.firebaseapp.com',
  projectId: 'dalya-ulpan-911c7',
  appId: '1:499199017932:web:76a0f875272a3d17175369',
};

// The only accounts that see the admin board: Dalya (the teacher) and Ariel (who looks after the site).
// Everyone else who signs in is a student. firestore.rules holds the same two addresses: change both together.
export const OWNERS = ['dalyaf@gmail.com', 'ariel1w@gmail.com'];
export const ADMIN_ROLES = { 'dalyaf@gmail.com': 'מורה', 'ariel1w@gmail.com': 'תמיכה באתר' };

export const SITE = {
  name: 'האולפן של דליה',
  tagline: 'עברית למטפלים באמנות',
  taglineEn: 'Hebrew for Art Therapists',
  teacher: 'דליה ויסברוד',
  teacherEn: 'Dalya',
};
