import { Brain, LogOut, MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react'

export default function Sidebar({ user, threads, activeId, onNew, onSelect, onRename, onDelete, onLogout, onOpenMemory }) {
  return (
    <aside className="hidden md:flex flex-col w-64 shrink-0 border-r border-line bg-card p-4 h-screen overflow-y-auto">
      <button onClick={onNew} className="btn-primary flex items-center justify-center gap-2 mb-4">
        <Plus size={16} /> New chat
      </button>

      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted mb-2">
        <MessageSquare size={14} /> Chats
      </div>

      {threads.length === 0 ? (
        <p className="text-sm text-muted">No chats yet. Ask a question to start one.</p>
      ) : (
        <ul className="space-y-1">
          {threads.map((t) => (
            <li key={t.id} className="group relative">
              <button
                onClick={() => onSelect(t.id)}
                className={`w-full text-left truncate rounded-lg px-3 py-2 pr-16 text-sm hover:bg-paper
                  ${t.id === activeId ? 'bg-paper text-ink font-medium' : 'text-muted'}`}
              >
                {t.title}
              </button>
              <div className="absolute right-1 top-1/2 -translate-y-1/2 hidden group-hover:flex gap-1">
                <button
                  onClick={() => onRename(t)}
                  title="Rename"
                  className="p-1.5 rounded text-muted hover:text-ink hover:bg-line"
                >
                  <Pencil size={14} />
                </button>
                <button
                  onClick={() => onDelete(t)}
                  title="Delete"
                  className="p-1.5 rounded text-muted hover:text-bad hover:bg-line"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto pt-4 border-t border-line flex items-center justify-between gap-2">
        <span className="truncate text-xs text-muted" title={user?.email}>{user?.email}</span>
        <button
          onClick={onOpenMemory}
          title="What I remember about you"
          className="p-1.5 rounded text-muted hover:text-ink hover:bg-paper shrink-0 ml-auto"
        >
          <Brain size={16} />
        </button>
        <button
          onClick={onLogout}
          title="Log out"
          className="p-1.5 rounded text-muted hover:text-ink hover:bg-paper shrink-0"
        >
          <LogOut size={16} />
        </button>
      </div>
    </aside>
  )
}