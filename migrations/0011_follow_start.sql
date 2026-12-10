-- «تاريخ بدء المتابعة»: days before it don't count (send grid, card colour, active members,
-- the weekly card, the table's hearts). NULL means the group's creation date. Readings stay saved.
ALTER TABLE groups ADD COLUMN follow_start TEXT;
