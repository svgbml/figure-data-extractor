# Rscript make.R    Invented data, drawn with base R (rotated axis numbers, triangles, open circles).
args <- commandArgs(FALSE); setwd(dirname(sub("--file=", "", args[grep("--file=", args)])))
x <- c(1, 2.5, 4, 6.2, 8, 9.7); y1 <- c(120, 310, 455, 690, 870, 1010); y2 <- c(80, 150, 290, 380, 510, 560); s <- c(20, 35, 42, 60, 55, 71)
pdf("rbase.pdf", 5, 4); plot(x, y1, pch = 1, ylim = c(0, 1200), xlab = "Dose", ylab = "Signal"); points(x, y2, pch = 17, col = "firebrick"); lines(x, y1)
arrows(x, y2 - s, x, y2 + s, angle = 90, code = 3, length = .04, col = "firebrick"); invisible(dev.off())
