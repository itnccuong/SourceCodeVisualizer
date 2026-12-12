
/**
 * Turns `vgf_widget` into a dockable widget, that will stay on the
 *   left side of it's parent
 **/
function vgf_make_dockable_leftSide (vgf_widget)
{
  let self = vgf_widget;
  let frame = null;
  let destinationY = null;

  const cancelMove = function()
  {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    destinationY = null;
  };

  const moveTo = function(x, y, duration)
  {
    cancelMove();
    const startX = self.offsetLeft, startY = self.offsetTop;
    if (!duration || (startX === x && startY === y)
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    {
      self.vp_setXY(x, y);
      return;
    }
    destinationY = y;
    let startTime = null;
    const step = function(now)
    {
      startTime ??= now;
      const t = Math.min(1, (now - startTime) / duration);
      if (t === 1)
      {
        cancelMove();
        self.vp_setXY(x, y);
        return;
      }
      const remaining = (1 - t) ** 2;
      frame = requestAnimationFrame(step);
      self.vp_setXY(x + (startX - x) * remaining, y + (startY - y) * remaining);
    };
    frame = requestAnimationFrame(step);
  };

  let constructor = function()
  {
    self.vp_move_activator_object.addEventListener ("mouseup", self.vp_dock_fromEvent);
    self.addEventListener ("vp_windowBeforeStartMoving", self.vp_undock);
    self.addEventListener ("vp_beforeDelete", cancelMove);

    // Remember y position, that was set after docking
    //  Background: Expanding/shrinking of parent, will change self's y position.
    //              With this variable, we can restore the original position.
    self._vp_yPositionAtDockingTime = 0;

    return self;
  }



  let onParentSizeChanged = function(event){
    let y = vgf_button_movable_dockable_getYWithinElement (self, event.target, self._vp_yPositionAtDockingTime);
    if (destinationY !== y)
      moveTo(-self.offsetWidth, y, Math.abs(self.offsetTop - y) <= 10 ? 400 : 0);
  }

  let adjustPosition_instant = function(event){
    let y = vgf_button_movable_dockable_getYWithinElement (self, event.target, self._vp_yPositionAtDockingTime);
    // ResizeObserver also fires on attachment, before docking has finished.
    if (destinationY !== y)
      moveTo(-self.offsetWidth, y, 0);
  }


  let onParentWindowMoved = function(event){
    let e = new Event ("vp_windowMoved");
    self.dispatchEvent (e);
  }



  let onParentWindowBeforeDelete = function(event){
    self.vp_delete();
  }



  // Event listeners on parent (iff `self` is `docked`)
  let parentWindowEventListeners = [
      ["vp_windowMoved", onParentWindowMoved],
      ["vp_windowResizedByUser", adjustPosition_instant],
      ["vp_sizeChanged", onParentSizeChanged],
      ["vp_beforeDelete", onParentWindowBeforeDelete],
    ];


  self.vp_undock = function()
  {
    // remove event listening
    cancelMove();
    self.vp_clearEventListenerForForeignObject();
  }



  self.vp_dock_fromEvent = function(event)
  {
    let world = self.vp_getWorld()
    let newParent = world.vp_getWindowAt (event.x,event.y,self);
    return self.vp_dock (newParent);
  }


  self.vp_dock = function(target, options = {})
  {
    let parent = target;
    self.vp_undock();
    vgf_widget_dock (self, parent);

    if (!parent.vp_isWorld())
    {
      parentWindowEventListeners.forEach (evListener => {
        self.vp_addEventListenerForForeignObject (new VpEventListener (parent, evListener[0], evListener[1]));
      });
      vgf_window_unfocus_visually (self);

      // adjust to left side outside of window
      let x = -self.offsetWidth;
      let y = vgf_button_movable_dockable_getYWithinElement (self, target, options.y);
      moveTo(x, y, options.animate === false ? 0 : 500);

      self._vp_yPositionAtDockingTime = y;
    }
  }



  constructor();
  return self;
}




/**
 *  Return a y value, that would place `self` vertically within `element`
 *
 *  If `preferablePosition_undefiendable` is set, try to get as close to it as possible
 **/
function vgf_button_movable_dockable_getYWithinElement (self, element, preferablePosition_undefiendable)
{
  if (preferablePosition_undefiendable !== undefined && preferablePosition_undefiendable !== null)
    return Math.clamp (preferablePosition_undefiendable, 0, element.offsetHeight - self.offsetHeight);

  return Math.clamp (self.offsetTop, 0, element.offsetHeight - self.offsetHeight);
}