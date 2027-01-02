"use client";
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const ref = error.digest ? `ANAN-${error.digest.slice(0, 8).toUpperCase()}` : "ANAN-UNKNOWN";
  return (
    <html lang="bn"><body style={{ fontFamily: "system-ui, sans-serif", margin: 0 }}>
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20, textAlign: "center" }}>
        <div>
          <h1 style={{ fontSize: 26 }}>কিছু একটা সমস্যা হয়েছে</h1>
          <p style={{ color: "#535766" }}>পেজটা লোড হয়নি। আবার চেষ্টা করুন — আপনার কার্ট ও অর্ডার ঠিক আছে।</p>
          <p style={{ color: "#94969F", fontSize: 12 }}>Reference: {ref}</p>
          <button onClick={reset} style={{ background: "#FF3F6C", color: "#fff", border: 0, borderRadius: 8, padding: "12px 22px", fontWeight: 800, cursor: "pointer" }}>আবার চেষ্টা করুন</button>
        </div>
      </main>
    </body></html>
  );
}
