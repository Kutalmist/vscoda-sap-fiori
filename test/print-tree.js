const Module = require('module');
const path = require('path');
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  if (request === 'vscode') return path.resolve(__dirname, 'vscode-mock.js');
  return originalResolve.call(this, request, ...args);
};

const fs = require('fs');
const { parseXML } = require('../xmlParser');
const filePath = process.argv[2];
const content = fs.readFileSync(filePath, 'utf8');
const root = parseXML(content);

function buildServiceMap(node) {
  const map = new Map();
  function walk(n) {
    if (n.tag === 'Service' && n.attrs && n.attrs.uuid) map.set(n.attrs.uuid, n);
    (n.children || []).forEach(walk);
  }
  walk(node);
  return map;
}
const serviceMap = buildServiceMap(root);

function labelOf(xmlNode) {
  let displayNode = xmlNode;
  if (xmlNode.tag === 'Item' && xmlNode.attrs && xmlNode.attrs.serviceid) {
    const service = serviceMap.get(xmlNode.attrs.serviceid);
    if (service) displayNode = service;
  }
  return (displayNode.attrs && displayNode.attrs.name) || displayNode.tag;
}

function printTree(node, depth) {
  const label = labelOf(node);
  console.log('  '.repeat(depth) + `[${node.tag}] ${label}`);
  if (depth > 3) return;
  (node.children || []).forEach((c) => printTree(c, depth + 1));
}

printTree(root, 0);
