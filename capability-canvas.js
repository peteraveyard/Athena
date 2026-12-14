(() => {
  const canvas = document.getElementById('root-canvas');
  const cards = document.getElementById('card-canvas');
  const rootText = document.getElementById('graph-root-text');
  const ovals = document.getElementById('graph-capabilities');
  const links = canvas.querySelector('.graph-links');
  const root = canvas.querySelector('.graph-root');
  const svg = 'http://www.w3.org/2000/svg';
  let items = [];
  let elements = [];
  let drag;

  function initialPosition(index) {
    const offsets = [0, -0.23, 0.23, -0.37, 0.37];
    const slot = Math.floor(index / 2);
    const row = Math.floor(slot / offsets.length);
    const top = index % 2 === 0;
    const distance = Math.min(0.42, 0.24 + row * 0.08);
    return { x: 0.5 + offsets[slot % offsets.length], y: 0.5 + (top ? -distance : distance) };
  }

  function positioned(capability, index) {
    const { position } = capability;
    if (Number.isFinite(position?.x) && Number.isFinite(position?.y)) return capability;
    return { ...capability, position: initialPosition(index) };
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), Math.max(min, max));
  }

  function draw() {
    if (canvas.hidden) return;
    const bounds = canvas.getBoundingClientRect();
    const centre = root.getBoundingClientRect();
    elements.forEach(({ oval, line }, index) => {
      const { x, y } = items[index].position;
      const halfWidth = oval.offsetWidth / 2;
      const halfHeight = oval.offsetHeight / 2;
      const px = clamp(x * bounds.width, halfWidth + 4, bounds.width - halfWidth - 4);
      const py = clamp(y * bounds.height, halfHeight + 4, bounds.height - halfHeight - 4);
      oval.style.left = px + 'px';
      oval.style.top = py + 'px';

      const above = py < bounds.height / 2;
      line.setAttribute('x1', centre.left + centre.width / 2 - bounds.left);
      line.setAttribute('y1', (above ? centre.top : centre.bottom) - bounds.top);
      line.setAttribute('x2', px);
      line.setAttribute('y2', py + (above ? halfHeight : -halfHeight));
    });
    renderOverview();
  }

  function save(next) {
    try {
      window.athenaProjects.saveRootCanvas(next);
      items = next;
      status.textContent = 'Changes are saved in this browser.';
      return true;
    } catch {
      status.textContent = 'The browser could not save this change. Please try again.';
      return false;
    }
  }

  function startDrag(event, index, oval) {
    if (event.button !== 0 || event.target.closest('textarea, button') || drag) return;
    const bounds = oval.getBoundingClientRect();
    drag = {
      index, id: event.pointerId,
      offsetX: event.clientX - bounds.left - bounds.width / 2,
      offsetY: event.clientY - bounds.top - bounds.height / 2,
      original: items[index]
    };
    oval.setPointerCapture(event.pointerId);
    oval.classList.add('dragging');
  }

  function moveDrag(event, index, oval) {
    if (!drag || drag.id !== event.pointerId || drag.index !== index) return;
    const bounds = canvas.getBoundingClientRect();
    const halfWidth = oval.offsetWidth / 2;
    const halfHeight = oval.offsetHeight / 2;
    const x = clamp(event.clientX - bounds.left - drag.offsetX, halfWidth + 4, bounds.width - halfWidth - 4);
    const y = clamp(event.clientY - bounds.top - drag.offsetY, halfHeight + 4, bounds.height - halfHeight - 4);
    const moved = { ...items[index], position: { x: x / bounds.width, y: y / bounds.height } };
    items = items.map((item, itemIndex) => itemIndex === index ? moved : item);
    draw();
  }

  function endDrag(event, index, oval) {
    if (!drag || drag.id !== event.pointerId || drag.index !== index) return;
    const original = drag.original;
    drag = null;
    oval.classList.remove('dragging');
    if (event.type !== 'pointerup' || !save(items)) items[index] = original;
    draw();
  }

  function createOval(capability, index) {
    const line = document.createElementNS(svg, 'line');
    links.append(line);
    const oval = document.createElement('div');
    oval.className = 'graph-oval';
    if (capability.description) oval.title = capability.description;
    const grip = document.createElement('span');
    grip.className = 'drag-handle';
    grip.setAttribute('aria-hidden', 'true');
    grip.textContent = '⠿';
    const nameBox = document.createElement('div');
    nameBox.className = 'graph-name';
    const sizer = document.createElement('span');
    sizer.className = 'graph-name-sizer';
    sizer.setAttribute('aria-hidden', 'true');
    const input = document.createElement('textarea');
    input.rows = 1;
    input.value = capability.name;
    input.placeholder = 'Capability name';
    const resizeName = () => {
      sizer.textContent = input.value || input.placeholder;
      draw();
    };
    sizer.textContent = input.value || input.placeholder;
    input.addEventListener('input', resizeName);
    input.setAttribute('aria-label', 'Capability name ' + (index + 1));
    input.addEventListener('change', () => {
      const name = input.value.trim();
      const next = items.map((item, itemIndex) => itemIndex === index ? { ...item, name } : item);
      save(next);
      input.value = items[index].name;
      resizeName();
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        input.blur();
      }
    });
    nameBox.append(sizer, input);
    oval.append(grip, nameBox);
    let open;
    if (window.athenaWorkflow) {
      open = document.createElement('button');
      open.type = 'button';
      open.className = 'graph-open-problem';
      open.title = 'View use cases';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'graph-edit-name';
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', 'Edit capability name');
      const finishEditing = () => {
        input.hidden = true;
        open.hidden = false;
        open.textContent = input.value || 'View use cases';
        open.setAttribute('aria-label', open.textContent + ' · View use cases');
      };
      open.addEventListener('click', () => {
        // Earlier approved models can contain capabilities without identifiers.
        if (!items[index].id) {
          const next = items.slice();
          next[index] = { ...next[index], id: crypto.randomUUID() };
          window.athenaProjects.saveRootCanvas(next);
          items = next;
        }
        window.athenaWorkflow.openCapabilityUseCases(items[index].id);
      });
      edit.addEventListener('click', () => {
        open.hidden = true;
        input.hidden = false;
        input.focus();
        input.select();
      });
      input.addEventListener('blur', finishEditing);
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') open.focus();
      });
      nameBox.append(open);
      oval.append(edit);
      finishEditing();
    }
    oval.addEventListener('pointerdown', event => startDrag(event, index, oval));
    oval.addEventListener('pointermove', event => moveDrag(event, index, oval));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      oval.addEventListener(type, event => endDrag(event, index, oval));
    }
    ovals.append(oval);
    return { oval, line, input, open };
  }

  function render() {
    const definition = diagnosticState.rootApproved && diagnosticState.root?.definition;
    const showCanvas = Boolean(definition || window.athenaProjects.hasProjectCanvas());
    canvas.hidden = !showCanvas;
    cards.hidden = showCanvas;
    addButton.hidden = showCanvas;
    if (!showCanvas) return;

    document.getElementById('view-original-model').hidden = true;
    document.getElementById('view-diagnostic-model').hidden = true;
    const blankRoot = !definition && window.athenaWorkflow?.assignmentContext();
    root.querySelector('h2').hidden = !!blankRoot;
    rootText.textContent = blankRoot ? '' : definition || (diagnosticState.root
      ? 'Approve the draft to place it here.'
      : 'Define the project’s purpose in Ask Athena.');
    items = window.athenaProjects.rootCanvasCapabilities().map(positioned);
    drag = null;
    links.replaceChildren();
    ovals.replaceChildren();
    elements = items.map(createOval);
    draw();
  }

  function add(top) {
    const spots = [0.5, 0.27, 0.73, 0.13, 0.87];
    let position;
    for (const distance of [0.25, 0.35, 0.42]) {
      for (const x of spots) {
        const y = 0.5 + (top ? -distance : distance);
        if (items.every(item => Math.abs(item.position.x - x) > 0.13 || Math.abs(item.position.y - y) > 0.07)) {
          position = { x, y };
          break;
        }
      }
      if (position) break;
    }
    const capability = {
      id: crypto.randomUUID(), name: '', description: '',
      position: position ?? { x: 0.5, y: top ? 0.14 : 0.86 }
    };
    if (!save([...items, capability])) return;
    render();
    elements.at(-1).input.focus();
  }

  document.getElementById('graph-add-top').addEventListener('click', () => add(true));
  document.getElementById('graph-add-bottom').addEventListener('click', () => add(false));
  const resize = new ResizeObserver(draw);
  resize.observe(canvas);
  resize.observe(root);
  window.athenaCanvas = {
    render,
    focusCapability(id) {
      const index = items.findIndex(item => item.id === id);
      const node = elements[index];
      (node?.open ?? node?.input)?.focus();
    }
  };
  render();
})();
