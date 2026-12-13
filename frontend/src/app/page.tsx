
"use client";

import { useEffect, useState, type FormEvent } from "react";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

type User = {
  id: string;
  email: string;
};

type DocumentItem = {
  id: string;
  title: string;
  active_version?: number;
  created_at?: string;
};

type SourceItem = {
  source?: string;
  documentId?: string;
  page?: number;
  content?: string;
};

type Session = {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
};

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSignup, setIsSignup] = useState(false);

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [sources, setSources] = useState<SourceItem[]>([]);

  const [loading, setLoading] = useState(false);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const busy = loading || replacingId !== null || deleting;
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function apiRequest(
    endpoint: string,
    options: RequestInit = {},
    token?: string
  ) {
    const headers = new Headers(options.headers);

    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const response = await fetch(`${API_URL}${endpoint}`, {
      ...options,
      headers
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Request failed");
    }

    return data;
  }

  async function loadDocuments(token: string) {
    try {
      const data = await apiRequest("/api/documents", {}, token);
      setDocuments(data.documents || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load documents"
      );
    }
  }

  // Restore session from browser storage
  useEffect(() => {
    const savedSession = localStorage.getItem("virallens_session");
    const savedUser = localStorage.getItem("virallens_user");

    if (savedSession && savedUser) {
      try {
        const parsedSession: Session = JSON.parse(savedSession);
        const parsedUser: User = JSON.parse(savedUser);

        if (
          !parsedSession.access_token ||
          (parsedSession.expires_at &&
            parsedSession.expires_at * 1000 <= Date.now())
        ) {
          localStorage.removeItem("virallens_session");
          localStorage.removeItem("virallens_user");
          return;
        }

        apiRequest(
          "/api/auth/me",
          {},
          parsedSession.access_token
        )
          .then((data) => {
            setSession(parsedSession);
            setUser(data.user || parsedUser);
            loadDocuments(parsedSession.access_token);
          })
          .catch(() => {
            localStorage.removeItem("virallens_session");
            localStorage.removeItem("virallens_user");
          });
      } catch {
        localStorage.removeItem("virallens_session");
        localStorage.removeItem("virallens_user");
      }
    }
  }, []);

  // Signup and login
  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setMessage("");
    setLoading(true);

    try {
      const endpoint = isSignup
        ? "/api/auth/signup"
        : "/api/auth/login";

      const data = await apiRequest(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ email, password })
      });

      // Signup can return a session when email confirmation is disabled.
      // Only an explicit login should open the workspace.
      if (isSignup) {
        setIsSignup(false);
        setPassword("");
        setShowPassword(false);
        setMessage(
          data.session
            ? "Account created successfully. Please log in."
            : "Account created. Please confirm your email before logging in."
        );
        return;
      }

      if (!data.session) {
        setError("Login failed. Please try again.");
        return;
      }

      localStorage.setItem(
        "virallens_session",
        JSON.stringify(data.session)
      );

      localStorage.setItem(
        "virallens_user",
        JSON.stringify(data.user)
      );

      setSession(data.session);
      setUser(data.user);
      setMessage(data.message || "Authentication successful");

      await loadDocuments(data.session.access_token);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Authentication failed"
      );
    } finally {
      setLoading(false);
    }
  }

  // Logout
  async function handleLogout() {
    if (busy) return;
    setLoading(true);
    if (session) {
      try {
        await apiRequest(
          "/api/auth/logout",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              refresh_token: session.refresh_token
            })
          },
          session.access_token
        );
      } catch (err) {
        console.error("Logout error:", err);
      }
    }

    localStorage.removeItem("virallens_session");
    localStorage.removeItem("virallens_user");

    setSession(null);
    setUser(null);
    setQuestion("");
    setFile(null);
    setEmail("");
    setPassword("");
    setShowPassword(false);
    setIsSignup(false);
    setError("");
    setLoading(false);
    setDocuments([]);
    setAnswer("");
    setSources([]);
    setMessage("Logged out successfully.");
  }

  // Upload PDF
  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!file || !session || busy) return;

    setError("");
    setMessage("");
    setLoading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const data = await apiRequest(
        "/api/documents/upload",
        {
          method: "POST",
          body: formData
        },
        session.access_token
      );

      setMessage(data.message || "Document uploaded successfully");
      setFile(null);

      const input = document.getElementById(
        "pdf-file"
      ) as HTMLInputElement | null;

      if (input) input.value = "";

      await loadDocuments(session.access_token);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Upload failed"
      );
    } finally {
      setLoading(false);
    }
  }

  // Replace an existing PDF with a new version
  async function handleReplace(id: string, replacement: File) {
    if (!session || busy) return;
    if (!replacement.name.toLowerCase().endsWith(".pdf")) {
      setError("Please select a PDF file");
      return;
    }
    setReplacingId(id);
    setError("");
    setMessage("");
    try {
      const formData = new FormData();
      formData.append("file", replacement);
      const data = await apiRequest(
        `/api/documents/${encodeURIComponent(id)}/replace`,
        { method: "POST", body: formData },
        session.access_token
      );
      setAnswer("");
      setSources([]);
      setMessage(data.message || "Document replaced successfully");
      await loadDocuments(session.access_token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Replacement failed");
    } finally {
      setReplacingId(null);
    }
  }

  // Delete document
  async function handleDelete(id: string) {
    if (!session || busy) return;

    if (!window.confirm("Are you sure you want to delete this document?")) {
      return;
    }

    setError("");
    setMessage("");

    setDeleting(true);
    try {
      const data = await apiRequest(
        `/api/documents/${encodeURIComponent(id)}`,
        { method: "DELETE" },
        session.access_token
      );

      setAnswer("");
      setSources([]);
      setMessage(data.message || "Document deleted");
      await loadDocuments(session.access_token);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Delete failed"
      );
    } finally {
      setDeleting(false);
    }
  }

  // Chat with documents
  async function handleChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!question.trim() || !session || busy) return;

    setError("");
    setAnswer("");
    setSources([]);
    setLoading(true);

    try {
      const data = await apiRequest(
        "/api/chat",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ question })
        },
        session.access_token
      );

      setAnswer(data.answer || "No answer returned.");
      setSources(data.sources || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Chat request failed"
      );
    } finally {
      setLoading(false);
    }
  }

  const [showPassword, setShowPassword] = useState(false);
  const brand = <div className="brand"><Mark />ViralLens</div>;
  const notice = (error || message) && <p role="status" className={error ? "notice error" : "notice"}>{error || message}</p>;

  if (!session) return (
    <main className="access">
      <section className="showcase">
        {brand}
        <div className="pitch">
          <p className="eyebrow">Document intelligence</p>
          <h1>Ask your PDFs.<br /><span>See the evidence.</span></h1>
          <p>Get answers from your documents and follow each citation back to the page it came from.</p>
        </div>
        <svg className="waves" aria-hidden="true" viewBox="0 0 800 380" preserveAspectRatio="none">
          {Array.from({length: 48}, (_, i) => (
            <path key={i} d={`M-10 ${120+i*5} C230 ${-160+i*11} 380 ${520-i*6} 810 ${34+i*5}`} />
          ))}
        </svg>
      </section>
      <section className="account">
        <div>
          {brand}
          <h2>{isSignup ? "Create your account" : "Welcome back"}</h2>
          <p>{isSignup ? "Start asking questions about your PDFs." : "Log in to your ViralLens workspace."}</p>
          <form onSubmit={handleAuth}>
            <label htmlFor="email">Email address</label>
            <input id="email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" />
            <label htmlFor="password">Password</label>
            <div className="password">
              <input id="password" type={showPassword ? "text" : "password"} autoComplete={isSignup ? "new-password" : "current-password"} required minLength={6} value={password} onChange={e => setPassword(e.target.value)} placeholder={isSignup ? "At least 6 characters" : "Enter your password"} />
              <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M2 12 Q12 -4 22 12 Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>{showPassword && <path d="M3 3L21 21"/>}</svg>
              </button>
            </div>
            {notice}
            <button className="primary" disabled={loading}>{loading ? "Please wait…" : isSignup ? "Create account" : "Log in"} <span aria-hidden="true">→</span></button>
          </form>
          <p className="switch">{isSignup ? "Already have an account?" : "New to ViralLens?"} <button disabled={loading} onClick={() => { setIsSignup(!isSignup); setError(""); setMessage(""); setShowPassword(false); }}>{isSignup ? "Log in" : "Create an account"}</button></p>
        </div>
      </section>
    </main>
  );

  const ready = documents.some(doc => doc.active_version !== 0);
  return (
    <main className="workspace">
      <header>{brand}<span title={user?.email}>{user?.email}</span><button className="outline" onClick={handleLogout} disabled={busy}>Log out</button></header>
      <aside>
        <h2>Documents <small>{documents.length}</small></h2>
        <form onSubmit={handleUpload}>
          <input id="pdf-file" hidden type="file" disabled={busy} accept="application/pdf,.pdf" onChange={e => setFile(e.target.files?.[0] || null)} />
          <button type="button" className="choose" disabled={busy} onClick={() => document.getElementById("pdf-file")?.click()}>{file?.name || "＋  Choose a PDF"}</button>
          {file && <button className="primary" disabled={busy}>Upload PDF</button>}
        </form>
        {!documents.length && <p>Your uploaded PDFs will appear here.</p>}
        {documents.map(doc => (
          <article key={doc.id}>
            <strong>{doc.title}</strong>
            <p>{doc.active_version === 0 ? "Processing" : "Version " + (doc.active_version ?? 1)}</p>
            <input hidden id={`replace-${doc.id}`} type="file" accept="application/pdf,.pdf" disabled={busy} onChange={e => {
              const selected = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (selected) void handleReplace(doc.id, selected);
            }} />
            <button disabled={busy} onClick={() => document.getElementById(`replace-${doc.id}`)?.click()}>{replacingId === doc.id ? "Replacing…" : "Replace PDF"}</button>
            <button disabled={busy} onClick={() => handleDelete(doc.id)}>Delete</button>
          </article>
        ))}
      </aside>
      <section className="chat">
        <div>
          {notice}
          {busy && <p role="status">Working…</p>}
          {!answer && <>
            <Mark />
            <h1>Ask your documents</h1>
            <p>{ready ? "Answers include references to your PDFs." : "Upload a PDF to start asking questions."}</p>
          </>}
          <form onSubmit={handleChat}>
            <textarea aria-label="Question" rows={3} value={question} onChange={e => setQuestion(e.target.value)} placeholder="What would you like to know?" />
            <button className="primary" disabled={!ready || busy || !question.trim()}>Ask ViralLens <span aria-hidden="true">↑</span></button>
          </form>
          {answer && <section className="result" aria-live="polite">
            <h2>Answer</h2><p>{answer}</p>
            {sources.length > 0 && <h3>Sources ({sources.length})</h3>}
            {sources.map((source, index) => (
              <details key={index}>
                <summary>{source.source || "Source " + (index + 1)} · {documents.find(doc => doc.id === source.documentId)?.title || "Document"}{source.page ? " · Page " + source.page : ""}</summary>
                <p>{source.content}</p>
              </details>
            ))}
          </section>}
        </div>
      </section>
    </main>
  );
}

function Mark() {
  return <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <rect width="36" height="36" rx="11" fill="#6355ed"/>
    <path d="M7 10h6l6 13-3 6z" fill="white"/>
    <path d="M17 19 22 8h7L19 29h-3z" fill="#b6fff0"/>
  </svg>;
}
