require ("./vgf_widget.js");

// Keep the widget's layout origin at the docker. A single vector stroke
// extends beyond it without allocating a bitmap spanning the two windows.
const VgfLine = function()
{
  const self = new VgfWidget("div");
  self.classList.add("VgfLine");
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "1");
  svg.setAttribute("height", "1");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(ns, "line");
  svg.appendChild(line);
  self.appendChild(svg);

  self.vp_setColor = color => line.setAttribute("stroke", color);
  self.vp_setEndpoints = function(x1, y1, x2, y2)
  {
    line.setAttribute("x1", x1);
    line.setAttribute("y1", y1);
    line.setAttribute("x2", x2);
    line.setAttribute("y2", y2);
  };
  return self;
};