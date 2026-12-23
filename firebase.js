import { firebaseConfig } from './firebase-config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, sendPasswordResetEmail }
  from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, setDoc, deleteDoc, writeBatch, increment, onSnapshot, query, where, orderBy, limit }
  from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

export const configured = !firebaseConfig.apiKey.startsWith('PASTE');
let auth, db;
if (configured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
}

export const watchUser = cb => onAuthStateChanged(auth, cb);
export const signUp = (e, p) => createUserWithEmailAndPassword(auth, e, p);
export const logIn = (e, p) => signInWithEmailAndPassword(auth, e, p);
export const logOut = () => signOut(auth);
export const resetPassword = e => sendPasswordResetEmail(auth, e);

/* each owner: users/{uid}, users/{uid}/products, users/{uid}/bills */
const shopDoc = uid => doc(db, 'users', uid);
const productDoc = (uid, id) => doc(db, 'users', uid, 'products', id);

// shopIds/{id} can only be created once (see firestore.rules), so two shops never share an ID
export async function createShop(uid, data) {
  for (let attempt = 0; ; attempt++) {
    const id = 'SRX-' + Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0');
    const batch = writeBatch(db);
    batch.set(doc(db, 'shopIds', id), { uid });
    batch.set(shopDoc(uid), { ...data, id });
    try { await batch.commit(); return id; }
    catch (e) { if (attempt >= 2) throw e; }
  }
}
export const saveShop = (uid, data) => setDoc(shopDoc(uid), data);
export const saveProduct = (uid, id, p) => setDoc(productDoc(uid, id), p);
export const removeProduct = (uid, id) => deleteDoc(productDoc(uid, id));

export function saveBill(uid, id, bill, stock) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid, 'bills', id), bill);
  stock.forEach(s => batch.update(productDoc(uid, s.id), { stock: increment(-s.qty) }));
  return batch.commit();
}

export function watchData(uid, todayStart, on) {
  const bills = collection(db, 'users', uid, 'bills');
  const list = snap => snap.docs.map(d => d.data());
  return [
    onSnapshot(shopDoc(uid), { includeMetadataChanges: true }, s => {
      // an empty cache does not mean the shop is missing: wait for the server
      if (!s.exists() && s.metadata.fromCache) return;
      on.shop(s.data());
    }, on.error),
    onSnapshot(collection(db, 'users', uid, 'products'), s => on.products(list(s)), on.error),
    onSnapshot(query(bills, orderBy('ts', 'desc'), limit(100)), s => on.bills(list(s)), on.error),
    onSnapshot(query(bills, where('ts', '>=', todayStart)), s => on.today(list(s)), on.error)
  ];
}
