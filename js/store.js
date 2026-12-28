// Everything that talks to Firebase. The rest of the page only sees the small db interface below.
import { firebaseConfig } from "./firebase-config.js";
const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";

export async function openStore() {
  const emulator = ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("emulator");
  const config = emulator ? { apiKey: "demo", projectId: "demo-gctracker", authDomain: "demo-gctracker.firebaseapp.com" } : firebaseConfig;
  if (!config.apiKey || !config.projectId) return null;
  const [{ initializeApp }, A, F] = await Promise.all([import(SDK + "firebase-app.js"), import(SDK + "firebase-auth.js"), import(SDK + "firebase-firestore.js")]);
  const app = initializeApp(config), auth = A.getAuth(app), fs = F.getFirestore(app);
  if (emulator) { A.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true }); F.connectFirestoreEmulator(fs, "127.0.0.1", 8080); }

  // Waits for the server's answer before the first update, so an offline page never looks like an empty campaign.
  const listen = (ref, cb, fail) => {
    let live = false;
    return F.onSnapshot(ref, { includeMetadataChanges: true }, s => { live ||= !s.metadata.fromCache; if (live) cb(s); }, fail);
  };
  // Every path starts at base: "" for the first party and for what all parties share, "parties/<id>/" for any other party.
  const within = base => ({
    collection: name => ({
      add: data => F.addDoc(F.collection(fs, base + name), data),
      onSnapshot: (cb, fail) => listen(F.collection(fs, base + name), cb, fail)
    }),
    doc: path => {
      const ref = F.doc(fs, base + path);
      return {
        set: data => F.setDoc(ref, data),
        update: data => F.updateDoc(ref, data),
        delete: () => F.deleteDoc(ref),
        onSnapshot: (cb, fail) => listen(ref, s => cb({ exists: s.exists(), data: () => s.data(), pending: s.metadata.hasPendingWrites }), fail)
      };
    },
    newId: name => F.doc(F.collection(fs, base + name)).id,
    increment: n => F.increment(n), // added on the server, so two changes at once both count
    union: v => F.arrayUnion(v), // adds to a list on the server, without losing what another device added
    // All of the writes are saved, or none of them. ops = [path, data], [path, null] to delete, [path, fields, true] to change
    // only those fields, or [path, fields, "merge"] to do that and create the record if there is none.
    commit: ops => {
      const batch = F.writeBatch(fs);
      for (const [path, data, partly] of ops) {
        const ref = F.doc(fs, base + path);
        data === null ? batch.delete(ref) : partly === "merge" ? batch.set(ref, data, { merge: true }) : partly ? batch.update(ref, data) : batch.set(ref, data);
      }
      return batch.commit();
    },
    // {collection: {id: fields}} straight from the server, not from this page's copy.
    readAll: async names => Object.fromEntries(await Promise.all(names.map(async name => {
      const q = await F.getDocsFromServer(F.collection(fs, base + name));
      return [name, Object.fromEntries(q.docs.map(d => [d.id, d.data()]))];
    })))
  });

  const provider = new A.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return {
    within,
    onUser: cb => A.onAuthStateChanged(auth, cb),
    // A pop-up, because the redirect flow needs extra hosting set-up outside Firebase Hosting.
    signIn: () => A.signInWithPopup(auth, provider),
    // Sign-in by email: Firebase sends a link that leads back to backTo, and the address is typed again if it's opened on another device.
    sendMail: (email, backTo) => A.sendSignInLinkToEmail(auth, email, { url: backTo, handleCodeInApp: true }),
    isMailLink: href => A.isSignInWithEmailLink(auth, href),
    finishMail: (email, href) => A.signInWithEmailLink(auth, email, href),
    signOut: () => A.signOut(auth)
  };
}
