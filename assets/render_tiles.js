ObjC.import('AppKit');
ObjC.import('Foundation');

function colorFromHex(hex) {
    var clean = String(hex || '').trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
        return $.NSColor.colorWithCalibratedRedGreenBlueAlpha(0.16, 0.18, 0.24, 1.0);
    }
    var r = parseInt(clean.slice(0, 2), 16) / 255.0;
    var g = parseInt(clean.slice(2, 4), 16) / 255.0;
    var b = parseInt(clean.slice(4, 6), 16) / 255.0;
    return $.NSColor.colorWithCalibratedRedGreenBlueAlpha(r, g, b, 1.0);
}

function resolveAppBundle(rawName) {
    if (!rawName) return null;
    var safeName = ObjC.unwrap($(String(rawName)).lastPathComponent);
    if (!safeName || safeName === '.' || safeName === '..') return null;
    var bundleName = safeName.endsWith('.app') ? safeName : (safeName + '.app');
    var fm = $.NSFileManager.defaultManager;
    var roots = [
        '/Applications',
        '/Applications/Utilities',
        '/System/Applications',
        '/System/Applications/Utilities',
        '/System/Library/CoreServices'
    ];
    for (var i = 0; i < roots.length; i++) {
        var candidate = roots[i] + '/' + bundleName;
        if (fm.fileExistsAtPath(candidate)) {
            return candidate;
        }
    }
    var subdirs = fm.contentsOfDirectoryAtPathError('/Applications', null);
    if (subdirs && !subdirs.isNil()) {
        var count = subdirs.count;
        for (var j = 0; j < count; j++) {
            var sub = ObjC.unwrap(subdirs.objectAtIndex(j));
            if (sub && !sub.endsWith('.app')) {
                var candidate2 = '/Applications/' + sub + '/' + bundleName;
                if (fm.fileExistsAtPath(candidate2)) {
                    return candidate2;
                }
            }
        }
    }
    return null;
}

function renderTile(req) {
    var width = 240;
    var height = 240;
    var rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
        null, width, height, 8, 4, true, false, $.NSCalibratedRGBColorSpace, 0, 0
    );
    if (!rep || rep.isNil()) return false;

    $.NSGraphicsContext.saveGraphicsState;
    var ctx = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep);
    $.NSGraphicsContext.setCurrentContext(ctx);

    var rect = $.NSMakeRect(0, 0, width, height);
    var baseColor = colorFromHex(req.color);
    var topColor = baseColor.blendedColorWithFractionOfColor(0.18, $.NSColor.whiteColor);
    var bottomColor = baseColor.blendedColorWithFractionOfColor(0.28, $.NSColor.blackColor);
    var grad = $.NSGradient.alloc.initWithStartingColorEndingColor(bottomColor, topColor);
    grad.drawInRectAngle(rect, 90.0);

    var iconImg = null;
    var isSymbol = false;
    var isCustomIcon = false;

    if (req.customIconPath) {
        var customLoaded = $.NSImage.alloc.initWithContentsOfFile(String(req.customIconPath));
        if (customLoaded && !customLoaded.isNil()) {
            iconImg = customLoaded;
            isCustomIcon = true;
        }
    }

    if ((!iconImg || iconImg.isNil()) && req.app) {
        var appPath = resolveAppBundle(req.app);
        if (appPath) {
            iconImg = $.NSWorkspace.sharedWorkspace.iconForFile(appPath);
        }
    }

    if ((!iconImg || iconImg.isNil()) && req.symbol) {
        var symImg = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription(String(req.symbol), '');
        if (symImg && !symImg.isNil()) {
            var cfg = $.NSImageSymbolConfiguration.configurationWithPointSizeWeight(80.0, $.NSFontWeightSemibold);
            iconImg = symImg.imageWithSymbolConfiguration(cfg);
            isSymbol = true;
        }
    }

    var hasBigText = req.bigText && String(req.bigText).length > 0;
    var hasSubText = req.subText && String(req.subText).length > 0;

    if (hasBigText) {
        var bigStr = String(req.bigText);
        var bigPara = $.NSMutableParagraphStyle.alloc.init;
        bigPara.setAlignment($.NSTextAlignmentCenter);
        bigPara.setLineBreakMode($.NSLineBreakByTruncatingTail);

        var bigShadow = $.NSShadow.alloc.init;
        bigShadow.setShadowColor($.NSColor.colorWithCalibratedWhiteAlpha(0.0, 0.45));
        bigShadow.setShadowOffset($.NSMakeSize(0, -2));
        bigShadow.setShadowBlurRadius(5.0);

        var bigSize = bigStr.length <= 5 ? 54.0 : (bigStr.length <= 8 ? 40.0 : 30.0);
        var bigFont = $.NSFont.monospacedDigitSystemFontOfSizeWeight(bigSize, $.NSFontWeightBold);
        var bigAttrs = $.NSMutableDictionary.dictionary;
        bigAttrs.setObjectForKey(bigFont, $.NSFontAttributeName);
        bigAttrs.setObjectForKey($.NSColor.whiteColor, $.NSForegroundColorAttributeName);
        bigAttrs.setObjectForKey(bigPara, $.NSParagraphStyleAttributeName);
        bigAttrs.setObjectForKey(bigShadow, $.NSShadowAttributeName);

        var bigY = hasSubText ? 116.0 : 96.0;
        $(bigStr).drawInRectWithAttributes($.NSMakeRect(12, bigY, width - 24, 72), bigAttrs);

        if (hasSubText) {
            var subFont = $.NSFont.systemFontOfSizeWeight(22.0, $.NSFontWeightSemibold);
            var subAttrs = $.NSMutableDictionary.dictionary;
            subAttrs.setObjectForKey(subFont, $.NSFontAttributeName);
            subAttrs.setObjectForKey($.NSColor.colorWithCalibratedWhiteAlpha(1.0, 0.86), $.NSForegroundColorAttributeName);
            subAttrs.setObjectForKey(bigPara, $.NSParagraphStyleAttributeName);
            $(String(req.subText)).drawInRectWithAttributes($.NSMakeRect(12, 74, width - 24, 34), subAttrs);
        }
    } else if (iconImg && !iconImg.isNil()) {
        if (isSymbol) {
            var sz = iconImg.size;
            var tinted = $.NSImage.alloc.initWithSize(sz);
            tinted.lockFocus;
            $.NSColor.whiteColor.set;
            var r = $.NSMakeRect(0, 0, sz.width, sz.height);
            iconImg.drawInRectFromRectOperationFraction(r, $.NSZeroRect, $.NSCompositingOperationSourceOver, 1.0);
            $.NSRectFillUsingOperation(r, $.NSCompositingOperationSourceAtop);
            tinted.unlockFocus;

            var maxDim = 104.0;
            var scale = Math.min(maxDim / Math.max(sz.width, 1.0), maxDim / Math.max(sz.height, 1.0));
            var drawW = sz.width * scale;
            var drawH = sz.height * scale;
            var drawRect = $.NSMakeRect((width - drawW) / 2.0, 86.0 + (maxDim - drawH) / 2.0, drawW, drawH);
            tinted.drawInRectFromRectOperationFraction(drawRect, $.NSZeroRect, $.NSCompositingOperationSourceOver, 0.98);
        } else if (isCustomIcon) {
            var csz = iconImg.size;
            var boxSize = 124.0;
            var cScale = Math.min(boxSize / Math.max(csz.width, 1.0), boxSize / Math.max(csz.height, 1.0));
            var cW = csz.width * cScale;
            var cH = csz.height * cScale;
            var cRect = $.NSMakeRect((width - cW) / 2.0, 78.0 + (boxSize - cH) / 2.0, cW, cH);
            $.NSGraphicsContext.saveGraphicsState;
            var clipPath = $.NSBezierPath.bezierPathWithRoundedRectXRadiusYRadius(cRect, 20.0, 20.0);
            clipPath.addClip;
            iconImg.drawInRectFromRectOperationFraction(cRect, $.NSZeroRect, $.NSCompositingOperationSourceOver, 1.0);
            $.NSGraphicsContext.restoreGraphicsState;
        } else {
            var iconSize = 122.0;
            var appRect = $.NSMakeRect((width - iconSize) / 2.0, 78.0, iconSize, iconSize);
            iconImg.drawInRectFromRectOperationFraction(appRect, $.NSZeroRect, $.NSCompositingOperationSourceOver, 1.0);
        }
    }

    var label = String(req.label || '');
    var para = $.NSMutableParagraphStyle.alloc.init;
    para.setAlignment($.NSTextAlignmentCenter);
    para.setLineBreakMode($.NSLineBreakByTruncatingTail);

    var shadow = $.NSShadow.alloc.init;
    shadow.setShadowColor($.NSColor.colorWithCalibratedWhiteAlpha(0.0, 0.55));
    shadow.setShadowOffset($.NSMakeSize(0, -2));
    shadow.setShadowBlurRadius(4.0);

    var fontSize = label.length > 11 ? 24.0 : 28.0;
    var font = $.NSFont.systemFontOfSizeWeight(fontSize, $.NSFontWeightBold);
    var attrs = $.NSMutableDictionary.dictionary;
    attrs.setObjectForKey(font, $.NSFontAttributeName);
    attrs.setObjectForKey($.NSColor.whiteColor, $.NSForegroundColorAttributeName);
    attrs.setObjectForKey(para, $.NSParagraphStyleAttributeName);
    attrs.setObjectForKey(shadow, $.NSShadowAttributeName);

    var labelRect = $.NSMakeRect(12, 16, width - 24, 44);
    $(label).drawInRectWithAttributes(labelRect, attrs);

    $.NSGraphicsContext.restoreGraphicsState;

    var props = $.NSDictionary.dictionaryWithObjectForKey($(0.92), $.NSImageCompressionFactor);
    var jpg = rep.representationUsingTypeProperties($.NSBitmapImageFileTypeJPEG, props);
    if (!jpg || jpg.isNil()) return false;
    return jpg.writeToFileAtomically(String(req.outPath), true);
}

function run(argv) {
    if (!argv || argv.length < 1) {
        return 'Usage: render_tiles.js <manifest.json>';
    }
    var raw = $.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null);
    if (!raw || raw.isNil()) {
        throw new Error('Could not read manifest file');
    }
    var requests = JSON.parse(ObjC.unwrap(raw));
    var ok = 0;
    for (var i = 0; i < requests.length; i++) {
        if (renderTile(requests[i])) ok++;
    }
    return 'Rendered ' + ok + '/' + requests.length + ' tiles';
}
