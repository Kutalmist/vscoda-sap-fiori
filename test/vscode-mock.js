class ThemeColor { constructor(id) { this.id = id; } }
class ThemeIcon { constructor(id, color) { this.id = id; this.color = color; } }
class TreeItem {
  constructor(label, collapsibleState) {
    this.label = label;
    this.collapsibleState = collapsibleState;
  }
}
class EventEmitter {
  constructor() { this._l = []; }
  fire() { this._l.forEach((f) => f()); }
  get event() { return (cb) => this._l.push(cb); }
}
const TreeItemCollapsibleState = { None: 0, Collapsed: 1, Expanded: 2 };
module.exports = {
  ThemeColor,
  ThemeIcon,
  TreeItem,
  EventEmitter,
  TreeItemCollapsibleState,
  window: {},
  commands: {},
  workspace: { workspaceFolders: [], getConfiguration: () => ({ get: () => undefined }) }
};
