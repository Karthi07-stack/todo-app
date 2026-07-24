/* ==========================================================================
   THE LEDGER — app.js
   A state-driven to-do list: one in-memory `state` object is the single
   source of truth. Every user action mutates state, persists it to
   localStorage, then calls render() to rebuild the DOM from scratch.
   All list interactions (toggle/edit/delete) use ONE delegated listener
   on the <ul> rather than per-item listeners, so newly created items
   need no extra wiring.
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'ledger-todos-v1';

  /** @type {{id: string, text: string, completed: boolean}[]} */
  let todos = [];
  let currentFilter = 'all'; // 'all' | 'active' | 'completed'
  let editingId = null;      // id of the todo currently in inline-edit mode
  let suppressBlurCommit = false; // guards against a stray blur firing after Escape removes the input

  // ---- DOM references -----------------------------------------------------
  const listEl = document.getElementById('task-list');
  const formEl = document.getElementById('add-form');
  const inputEl = document.getElementById('task-input');
  const emptyStateEl = document.getElementById('empty-state');
  const totalChipEl = document.getElementById('total-chip');
  const remainingLabelEl = document.getElementById('remaining-label');
  const clearCompletedBtn = document.getElementById('clear-completed');
  const filtersEl = document.querySelector('.filters');

  // ==========================================================================
  // PERSISTENCE (localStorage)
  // ==========================================================================

  function loadTodos() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      // Defensive check in case storage was hand-edited or corrupted.
      return Array.isArray(parsed)
        ? parsed.filter((t) => t && typeof t.id === 'string' && typeof t.text === 'string')
        : [];
    } catch (err) {
      console.warn('Could not read saved tasks, starting fresh.', err);
      return [];
    }
  }

  function saveTodos() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
    } catch (err) {
      // e.g. storage full or disabled (private browsing in some browsers)
      console.warn('Could not save tasks to localStorage.', err);
    }
  }

  // ==========================================================================
  // CRUD OPERATIONS  (all mutate `todos`, then persist + re-render)
  // ==========================================================================

  function createTodo(text) {
    const trimmed = text.trim();
    if (!trimmed) return;

    todos.unshift({
      id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random())),
      text: trimmed,
      completed: false,
    });

    commit();
  }

  function toggleTodo(id) {
    const todo = todos.find((t) => t.id === id);
    if (!todo) return;
    todo.completed = !todo.completed;
    commit();
  }

  function updateTodoText(id, newText) {
    const todo = todos.find((t) => t.id === id);
    if (!todo) return;

    const trimmed = newText.trim();
    if (!trimmed) {
      // Editing down to nothing removes the task, matching common
      // to-do UX (an empty task is meaningless).
      deleteTodo(id);
      return;
    }
    todo.text = trimmed;
    commit();
  }

  function deleteTodo(id) {
    const row = listEl.querySelector(`[data-id="${CSS.escape(id)}"]`);
    todos = todos.filter((t) => t.id !== id);

    if (row) {
      // Play the exit animation, then commit once it finishes so the
      // DOM removal doesn't cut the transition short.
      row.classList.add('removing');
      row.addEventListener('animationend', () => commit(), { once: true });
    } else {
      commit();
    }
  }

  function clearCompleted() {
    todos = todos.filter((t) => !t.completed);
    commit();
  }

  function commit() {
    saveTodos();
    render();
  }

  // ==========================================================================
  // RENDERING (Read + DOM generation)
  // ==========================================================================

  function getFilteredTodos() {
    if (currentFilter === 'active') return todos.filter((t) => !t.completed);
    if (currentFilter === 'completed') return todos.filter((t) => t.completed);
    return todos;
  }

  function render() {
    const filtered = getFilteredTodos();

    listEl.innerHTML = '';
    const fragment = document.createDocumentFragment();

    filtered.forEach((todo) => fragment.appendChild(buildTaskRow(todo)));
    listEl.appendChild(fragment);

    emptyStateEl.hidden = filtered.length !== 0;
    emptyStateEl.textContent = emptyStateMessage();

    updateCounts();
  }

  function emptyStateMessage() {
    if (todos.length === 0) return 'Nothing here. Add a task above to get started.';
    if (currentFilter === 'active') return 'Nothing active — everything is checked off.';
    if (currentFilter === 'completed') return 'No completed tasks yet.';
    return 'Nothing here.';
  }

  function updateCounts() {
    const remaining = todos.filter((t) => !t.completed).length;
    const completed = todos.length - remaining;

    totalChipEl.textContent = `${todos.length} ${todos.length === 1 ? 'item' : 'items'}`;
    totalChipEl.classList.remove('bump');
    // Force reflow so the bump animation can replay on repeated adds.
    void totalChipEl.offsetWidth;
    totalChipEl.classList.add('bump');

    remainingLabelEl.textContent = `${remaining} ${remaining === 1 ? 'item' : 'items'} left`;
    clearCompletedBtn.disabled = completed === 0;
  }

  function buildTaskRow(todo) {
    const li = document.createElement('li');
    li.className = 'task-item' + (todo.completed ? ' completed' : '');
    li.dataset.id = todo.id;

    // Checkbox (custom, animated checkmark)
    const check = document.createElement('button');
    check.type = 'button';
    check.className = 'task-check';
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-checked', String(todo.completed));
    check.setAttribute('aria-label', todo.completed ? 'Mark as active' : 'Mark as completed');
    check.dataset.action = 'toggle';
    check.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 12l5 5L20 6"/></svg>';
    li.appendChild(check);

    // Label / inline editor
    const label = document.createElement('div');
    label.className = 'task-label';
    label.dataset.action = 'edit-start';

    if (editingId === todo.id) {
      const editInput = document.createElement('input');
      editInput.type = 'text';
      editInput.className = 'task-edit-input';
      editInput.value = todo.text;
      editInput.maxLength = 140;
      editInput.dataset.action = 'edit-input';
      label.appendChild(editInput);
    } else {
      const span = document.createElement('span');
      span.className = 'task-label-text';
      span.textContent = todo.text; // textContent, never innerHTML: avoids XSS from stored task text
      label.appendChild(span);
    }
    li.appendChild(label);

    // Row actions: edit + delete
    const actions = document.createElement('div');
    actions.className = 'task-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'icon-btn';
    editBtn.dataset.action = 'edit-start';
    editBtn.setAttribute('aria-label', 'Edit task');
    editBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3Z"/></svg>';
    actions.appendChild(editBtn);

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'icon-btn delete';
    deleteBtn.dataset.action = 'delete';
    deleteBtn.setAttribute('aria-label', 'Delete task');
    deleteBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 6h14M9 6V4h6v2m-8 0 1 14h8l1-14"/></svg>';
    actions.appendChild(deleteBtn);

    li.appendChild(actions);

    return li;
  }

  // ==========================================================================
  // INLINE EDIT MODE
  // ==========================================================================

  function startEdit(id) {
    if (todos.find((t) => t.id === id)?.completed) return; // don't edit completed items
    editingId = id;
    render();

    const input = listEl.querySelector(`[data-id="${CSS.escape(id)}"] .task-edit-input`);
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  function commitEdit(id, value) {
    editingId = null;
    updateTodoText(id, value);
  }

  function cancelEdit() {
    // Removing the focused edit <input> from the DOM (which render() does)
    // can itself fire a native 'blur' event. Suppress the delegated blur
    // handler for one tick so that stray event can't re-save the text the
    // user was trying to discard.
    suppressBlurCommit = true;
    editingId = null;
    render();
    setTimeout(() => { suppressBlurCommit = false; }, 0);
  }

  // ==========================================================================
  // EVENT WIRING
  // ==========================================================================

  // ---- Create: form submit ----
  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    createTodo(inputEl.value);
    inputEl.value = '';
    inputEl.focus();
  });

  // ---- Delegated click handler for the whole list: toggle / edit / delete ----
  listEl.addEventListener('click', (e) => {
    const row = e.target.closest('.task-item');
    if (!row) return;
    const id = row.dataset.id;
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;

    switch (actionEl.dataset.action) {
      case 'toggle':
        toggleTodo(id);
        break;
      case 'delete':
        deleteTodo(id);
        break;
      case 'edit-start':
        if (editingId !== id) startEdit(id);
        break;
    }
  });

  // ---- Delegated handlers for the inline edit <input> (save/cancel) ----
  listEl.addEventListener(
    'blur',
    (e) => {
      if (suppressBlurCommit) return;
      if (e.target.dataset && e.target.dataset.action === 'edit-input') {
        commitEdit(e.target.closest('.task-item').dataset.id, e.target.value);
      }
    },
    true // capture phase, since 'blur' does not bubble
  );

  listEl.addEventListener('keydown', (e) => {
    if (!(e.target.dataset && e.target.dataset.action === 'edit-input')) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.target.blur(); // triggers commitEdit via the blur handler above
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelEdit();
    }
  });

  // ---- Filters ----
  filtersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.filter-btn');
    if (!btn) return;
    currentFilter = btn.dataset.filter;

    filtersEl.querySelectorAll('.filter-btn').forEach((b) =>
      b.classList.toggle('is-active', b === btn)
    );
    render();
  });

  // ---- Clear completed ----
  clearCompletedBtn.addEventListener('click', clearCompleted);

  // ==========================================================================
  // INIT
  // ==========================================================================

  todos = loadTodos();
  render();
})();
