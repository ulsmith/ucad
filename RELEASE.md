# 0.2.6

- Moving a sketch item makes the constrained items connected to it follow. Locked items stay

# 0.2.5

- Tangent makes a line meet a circle. The first pick stays. The second moves

# 0.2.4

- Tangent keeps the first pick still. The second line or circle moves

# 0.2.3

- Show or hide the pivot a part turns around, from View or from Pivot in Properties. The mark starts hidden
- An assembly part turns around the centre of the whole assembly, the same point a drag uses
- A later turn on another axis keeps that pivot still

# 0.2.2

- fix for a pivot on an assembly part failing because the assembly has no features to rebuild

# 0.2.1

- Large assemblies stay whole in the viewport, including the grid

# 0.2.0

- Assemblies can hold other assemblies
- Nested assembly files keep their triangles when saved
- Large assemblies select, move, and update much faster
- Part size edits reuse unchanged work, including the first edit after a part opens
- A typed move waits less, and the spinner shows only for longer work
- Saved CAD files are smaller
- A feature highlight is kept until the selection or the mesh changes

# 0.1.7

- fix for switching tabs reloading a part and losing unsaved work
- Assemblies can turn workspace grids on or off
- fix for Update staying greyed out after a saved part used in an assembly is opened again

# 0.1.6

- Save as part from Edit, or from a right-click on a body or a solid
- fix for a round stopping at a split rim when the face continues
- fix for a ghost staying after the selection is cleared

# 0.1.5

- Panel blur in Appearance
- Fade on canvas is a 40% to 100% slider. 100% keeps the floating panels as they are
- Settings dialogs use smaller buttons
- fix for a file opened in another window failing to restore on refresh

# 0.1.4

- Floating glass docks, toolbar, status bar, and part tabs over the model
- Docked layout, panel opacity, and toolbar park in Appearance
- Floating panels fade while the pointer is on the canvas
- Toolbar shows the tools for the current mode, and can park at the top, left, right, or bottom
- Saved tabs appear at once, with a spinner while a part loads or you switch tabs
- A tab that could not open stays on the strip with an error mark

# 0.1.3

- Position arrows keep the number, and the solid follows while you move
- A move that only changes position shifts the finished solid, then draws after you pause
- fix for a moved solid jumping back from the number it shows
- fix for a turn around a pivot losing the new position

# 0.1.2

- Position arrows move a ghost, then draw the part after you pause
- fix for moving a chamfered part losing its edges
- fix for large solids hitting maximum call stack size when packing meshes
- fix for cannot add object to root node

# 0.1.1

- Help for constraints, solid constraints, the tab close menu, and clearing the selection
- fix for ghost showing at 0,0,0 on move for a split second

# 0.1.0

- fix for pivot distance being doubled when using cones to rotate around a pivot.
- fix for clearing selection on workspace when clicking on empty space.
- possible fixes for highlighting issues on hover
- improve the thread cut rebuilds, halfing the time it takes to rebuild a thread cut.
- Add full proper constraints management system with both sketch and solid constraints.
- Realign the architecture of the scaffolding, templates and workspaces to be more modular and easier to extend.
- bug with cut out on specific part
- orientation panel buttons should nto grow or shrink with object when resizing,
- add right click tab menu to do thing like cloass all, closer others on part and assembly tabs

# 0.0.10

- Privacy Policy and Terms of Service
- Save, open, and export parts on Google Drive
- Add a pyramid solid where you can specify the amount of sides
- Allow tube, cylinder, sphere and cone to have an oval cross section by specifying two radii (4 for a tube). Default to matched radii, with a checkbox to toggle oval and then a second radius input (or two for a tube).
- fix for shared solid edit dropping objects

# 0.0.9

- Compound > Diff icon looks kinda like merge icon... we need slightly better icons here to seperate the two, maybe merge is the one that needs to change as it looks like a less connected version fo the diff icon rather than combining two objects

- sketch - Cant re order sketch items in object explorer like we can solids

- sketch - when doing something like a line its start x end x end x start y end y... in that order, thats wrong needs to be start x start y end x end y so we group by point not by cordinate

- sketch when moving a point thats shared with another line or sketch item, if you click and move the point only one of them moves, so there seems to be no constraint. Now tracks other sketch items.

# 0.0.8

Tools > Drawing - In dark mode this is showing as light mode would, check it has dark mode available for drawing modal

Tools > Drawing - sometimes parts of hte edge are missing in some views, but not others

Tools > Drawing - Part name overflows past the box available, we should catanate the names with ... when name too long
