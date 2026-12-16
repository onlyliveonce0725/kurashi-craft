// 以前の index.html の計算部分をそのまま取り出したもの（比較テスト専用）
export function oldPack(matL, matW, kerf, cutItems) {
        // Guillotine 2D Bin Packing Heuristic
        // Sort pieces descending by Area to pack largest first
        cutItems.sort((a, b) => b.area - a.area);

        let bins = []; 
        let currentPiecesPacked = 0;
        let totalPiecesToPack = cutItems.length;
        let failSafeCounter = 0;

        // Try to pack all pieces. If we run out of space on current bins, add a new bin.
        while (currentPiecesPacked < totalPiecesToPack && failSafeCounter < 1000) {
            failSafeCounter++;
            let packedInExistingBin = false;

            for (let b = 0; b < bins.length; b++) {
                let bin = bins[b];
                
                // Try packing all unpacked items in this bin first
                for (let i = 0; i < cutItems.length; i++) {
                    let item = cutItems[i];
                    if (item.packed) continue;
                    
                    if (packGuillotine(bin, item, kerf)) {
                        packedInExistingBin = true;
                        currentPiecesPacked++;
                        break; // Packed an item, start from beginning to re-evaluate best fits or just continue?
                        // Restarting ensures we aggressively fill this space
                    }
                }
                if (packedInExistingBin) break; 
            }

            // If we couldn't pack any piece into existing bins, we need a new bin
            if (!packedInExistingBin) {
                bins.push({
                    number: bins.length + 1,
                    w: matW,
                    l: matL,
                    freeSpaces: [{x: 0, y: 0, w: matW, l: matL}],
                    usedSpaces: [],
                    items: []
                });
            }
        }
        

        return { bins, packed: currentPiecesPacked, total: totalPiecesToPack };
}
function packGuillotine(bin, item, kerf) {
        let bestSpaceIndex = -1;
        let bestScore = Infinity;
        let fitNode = null;

        for (let i = 0; i < bin.freeSpaces.length; i++) {
            let space = bin.freeSpaces[i];
            
            // Allow Rotation
            let canFitNormal = (item.w <= space.w && item.l <= space.l);
            let canFitRotated = (item.l <= space.w && item.w <= space.l);
            
            if (canFitNormal) {
                let score = (space.w * space.l) - (item.w * item.l); // Min Area Fit Heuristic
                if (score < bestScore) {
                    bestScore = score;
                    bestSpaceIndex = i;
                    fitNode = {x: space.x, y: space.y, w: item.w, l: item.l, rotated: false};
                }
            }
            if (canFitRotated) {
                let score = (space.w * space.l) - (item.w * item.l);
                if (score < bestScore) {
                    bestScore = score;
                    bestSpaceIndex = i;
                    fitNode = {x: space.x, y: space.y, w: item.l, l: item.w, rotated: true};
                }
            }
        }

        if (bestSpaceIndex !== -1) {
            let spaceToSplit = bin.freeSpaces[bestSpaceIndex];
            
            // Mark item packed
            item.packed = true;
            item.node = fitNode;
            bin.items.push(item);

            // SPLIT ALGORITHM (Maximize Area)
            let rightMaxAreaW = spaceToSplit.w - fitNode.w;
            let bottomMaxAreaL = spaceToSplit.l - fitNode.l;

            // Option 1: Split Horizontally (Right node goes all the way down)
            let rightOp1 = { x: fitNode.x + fitNode.w, y: spaceToSplit.y, w: rightMaxAreaW, l: spaceToSplit.l };
            let bottomOp1 = { x: spaceToSplit.x, y: fitNode.y + fitNode.l, w: fitNode.w, l: bottomMaxAreaL };

            // Option 2: Split Vertically (Bottom node goes all the way right)
            let rightOp2 = { x: fitNode.x + fitNode.w, y: fitNode.y, w: rightMaxAreaW, l: fitNode.l };
            let bottomOp2 = { x: spaceToSplit.x, y: fitNode.y + fitNode.l, w: spaceToSplit.w, l: bottomMaxAreaL };

            let maxArea1 = Math.max(rightOp1.w * rightOp1.l, bottomOp1.w * bottomOp1.l);
            let maxArea2 = Math.max(rightOp2.w * rightOp2.l, bottomOp2.w * bottomOp2.l);

            let rightNode, bottomNode;
            
            if (maxArea1 >= maxArea2) {
                rightNode = rightOp1;
                bottomNode = bottomOp1;
            } else {
                rightNode = rightOp2;
                bottomNode = bottomOp2;
            }

            // Kerf subtraction
            // The node directly touching the item gets kerf cut from its start boundary
            if (rightNode.w > kerf) {
                 rightNode.x += kerf;
                 rightNode.w -= kerf;
            } else { rightNode.w = 0; }
            
            if (bottomNode.l > kerf) {
                 bottomNode.y += kerf;
                 bottomNode.l -= kerf;
            } else { bottomNode.l = 0; }

            // Replace space with new splits
            bin.freeSpaces.splice(bestSpaceIndex, 1);
            if (rightNode.w > 0 && rightNode.l > 0) bin.freeSpaces.push(rightNode);
            if (bottomNode.w > 0 && bottomNode.l > 0) bin.freeSpaces.push(bottomNode);
            
            return true;
        }
        return false;
    }



